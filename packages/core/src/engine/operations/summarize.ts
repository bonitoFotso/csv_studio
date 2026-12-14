import { nextColumnId } from '../ids.ts';
import { normalizeKeyValue, type KeyNormalization } from '../keyNormalize.ts';
import { formatComputedNumber, parseTolerantNumber } from '../numberParse.ts';
import { datePeriodStart, formatDatePeriodLabel, nextDatePeriodStart, parseDateParts, type DatePeriod } from '../dateParse.ts';
import type { ApplyContext, Column, ColumnId, OperationDefinition, PortableParams, Row, Table } from '../types.ts';
import { columnName, makeReport, resolveId } from './reportUtil.ts';

export type BinningMode =
  | { kind: 'fixed_width'; width: number; start?: number }
  | { kind: 'fixed_count'; count: number }
  | { kind: 'explicit_boundaries'; boundaries: number[] }
  /** Regroupe une colonne de dates par période plutôt que par date exacte — sans ça, une colonne de
   * dates ne peut être groupée que jour par jour (souvent des centaines de groupes à un par ligne). */
  | { kind: 'date_period'; period: DatePeriod };

export interface GroupByColumn {
  columnId: ColumnId;
  /** 'none' = comparaison brute ("raw" dans la terminologie de la spec). */
  normalization: KeyNormalization;
  binning?: BinningMode;
}

export type AggFn = 'count' | 'countDistinct' | 'countNonEmpty' | 'sum' | 'avg' | 'min' | 'max' | 'median' | 'first' | 'concat';

export interface AggregateSpec {
  fn: AggFn;
  /** Requis pour toutes les fonctions sauf 'count' (qui compte les lignes du groupe). */
  columnId?: ColumnId;
  asName: string;
  /** Pour 'concat' ; défaut ', '. */
  separator?: string;
}

export interface SummarizeParams {
  groupBy: GroupByColumn[];
  aggregates: AggregateSpec[];
}

interface BinDef {
  label: string;
  test: (n: number) => boolean;
}

interface BinSet {
  bins: BinDef[];
  find: (n: number) => BinDef | undefined;
}

function formatBinBound(n: number): string {
  return formatComputedNumber(n);
}

/**
 * Plafond commun du nombre de tranches/périodes comblées (y compris vides) pour un regroupement.
 * Au-delà, on ne garde que les tranches/périodes réellement observées dans la donnée (largeur fixe,
 * dates) ou on refuse explicitement (nombre de tranches demandé).
 */
export const MAX_FILLED_BINS = 1000;

/**
 * Repli de `fixed_width` au-delà de `MAX_FILLED_BINS` : une tranche par indice observé, dans
 * l'ordre croissant. Mêmes bornes et même convention que le cas normal (intervalle semi-ouvert
 * [lo, hi), la dernière tranche inclut la valeur max quand elle tombe pile sur une borne).
 */
function observedFixedWidthBins(values: number[], start: number, width: number, dataMax: number): BinSet {
  const indexOf = (n: number) => {
    let i = Math.floor((n - start) / width);
    if (i > 0 && n === dataMax && start + i * width === n) i -= 1;
    return i;
  };
  const indexes = new Set<number>();
  for (const v of values) {
    const i = indexOf(v);
    if (i >= 0) indexes.add(i);
  }
  const byIndex = new Map<number, BinDef>();
  for (const i of [...indexes].sort((a, b) => a - b)) {
    const lo = start + i * width;
    byIndex.set(i, { label: `${formatBinBound(lo)}–${formatBinBound(lo + width)}`, test: (n) => n >= start && indexOf(n) === i });
  }
  // Recherche par indice (O(1)) : ici le nombre de tranches peut atteindre le nombre de lignes,
  // un `find()` linéaire par ligne deviendrait quadratique.
  return { bins: [...byIndex.values()], find: (n) => (n >= start ? byIndex.get(indexOf(n)) : undefined) };
}

/** Tranches en nombre borné (≤ MAX_FILLED_BINS) : une recherche linéaire suffit. */
function linearBinSet(bins: BinDef[]): BinSet {
  return { bins, find: (n) => bins.find((b) => b.test(n)) };
}

function computeBins(values: number[], mode: Exclude<BinningMode, { kind: 'date_period' }>): BinSet {
  if (mode.kind === 'explicit_boundaries') {
    const b = mode.boundaries;
    const bins: BinDef[] = [];
    for (let i = 0; i < b.length - 1; i++) {
      const lo = b[i];
      const hi = b[i + 1];
      const isLast = i === b.length - 2;
      bins.push({
        label: `${formatBinBound(lo)}–${formatBinBound(hi)}`,
        test: isLast ? (n) => n >= lo && n <= hi : (n) => n >= lo && n < hi,
      });
    }
    return linearBinSet(bins);
  }

  if (values.length === 0) return linearBinSet([]);
  const { min: dataMin, max: dataMax } = minMax(values);

  if (mode.kind === 'fixed_width') {
    const width = mode.width;
    const start = mode.start ?? dataMin;
    if (!Number.isFinite(start) || !Number.isFinite(width) || width <= 0) {
      throw new Error(`Tranches de largeur fixe invalides (largeur ${width}, départ ${start}) : la largeur doit être un nombre fini strictement positif et le départ un nombre fini.`);
    }
    // Même garde-fou que pour les périodes de date : une largeur minuscule sur une grande plage
    // (ou une valeur aberrante) produirait des centaines de milliers de tranches vides.
    if ((dataMax - start) / width >= MAX_FILLED_BINS) return observedFixedWidthBins(values, start, width, dataMax);
    const bins: BinDef[] = [];
    let cursor = start;
    for (;;) {
      // `lo`/`hi` doivent être des bindings frais à chaque itération : les closures `test`
      // capturent la variable, pas sa valeur — les réutiliser à travers les tours de boucle
      // ferait que toutes les tranches testent avec les bornes de la dernière itération.
      const lo = cursor;
      const hi = lo + width;
      const isLast = hi >= dataMax;
      bins.push({ label: `${formatBinBound(lo)}–${formatBinBound(hi)}`, test: isLast ? (n) => n >= lo && n <= hi : (n) => n >= lo && n < hi });
      if (isLast) break;
      cursor = hi;
    }
    return linearBinSet(bins);
  }

  // fixed_count
  const count = Math.max(1, Math.floor(mode.count));
  if (!Number.isFinite(count) || count > MAX_FILLED_BINS) {
    throw new Error(`Nombre de tranches trop élevé (${mode.count}) : au plus ${MAX_FILLED_BINS}.`);
  }
  const span = dataMax - dataMin;
  const width = span === 0 ? 1 : span / count;
  const bins: BinDef[] = [];
  for (let i = 0; i < count; i++) {
    const lo = dataMin + i * width;
    const isLast = i === count - 1;
    const hi = isLast ? dataMax : dataMin + (i + 1) * width;
    bins.push({ label: `${formatBinBound(lo)}–${formatBinBound(hi)}`, test: isLast ? (n) => n >= lo && n <= hi : (n) => n >= lo && n < hi });
  }
  return linearBinSet(bins);
}

function binLabelFor(rawValue: string, bins: BinSet): string {
  const n = parseTolerantNumber(rawValue);
  if (n === null) return '(non numérique)';
  const bin = bins.find(n);
  return bin ? bin.label : 'hors plage';
}

/** Min/max par boucle — jamais `Math.min(...values)` : étaler un tableau de plusieurs centaines de
 * milliers d'éléments en arguments dépasse la limite de pile du moteur JS (`RangeError`). */
function minMax(values: number[]): { min: number; max: number } {
  let min = Infinity;
  let max = -Infinity;
  for (const v of values) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return { min, max };
}

/**
 * Au-delà de ce nombre de périodes entre la plus ancienne et la plus récente date, on ne comble
 * plus les périodes vides : une seule date aberrante (ex. "01/01/1900" saisie par erreur) en mode
 * "jour" produirait sinon des dizaines de milliers de groupes vides — multipliés par le produit
 * cartésien des autres colonnes de regroupement. On garde alors uniquement les périodes observées,
 * toujours dans l'ordre chronologique.
 */
export const MAX_FILLED_DATE_PERIODS = MAX_FILLED_BINS;

/** Étiquette par début de période (UTC ms), dans l'ordre chronologique d'insertion. */
type DateBins = Map<number, string>;

/**
 * Une période par étiquette, énumérées du min au max observés dans la colonne (comme les tranches
 * numériques : une période sans aucune ligne apparaît quand même, avec un compte de zéro, plutôt
 * que de disparaître silencieusement d'un graphique en série temporelle) — sauf si l'étendue
 * dépasse `MAX_FILLED_DATE_PERIODS`, voir plus haut.
 */
function computeDateBins(rawValues: string[], period: DatePeriod): DateBins {
  const observed = new Set<number>();
  for (const v of rawValues) {
    const parts = parseDateParts(v);
    if (parts) observed.add(datePeriodStart(parts, period));
  }
  const bins: DateBins = new Map();
  if (observed.size === 0) return bins;

  const { min, max } = minMax([...observed]);
  const filled: number[] = [];
  let cursor = min;
  for (;;) {
    filled.push(cursor);
    if (cursor >= max) break;
    if (filled.length >= MAX_FILLED_DATE_PERIODS) {
      for (const start of [...observed].sort((a, b) => a - b)) bins.set(start, formatDatePeriodLabel(start, period));
      return bins;
    }
    cursor = nextDatePeriodStart(cursor, period);
  }
  for (const start of filled) bins.set(start, formatDatePeriodLabel(start, period));
  return bins;
}

function dateBinLabelFor(rawValue: string, period: DatePeriod, bins: DateBins): string {
  const parts = parseDateParts(rawValue);
  if (!parts) return '(date invalide)';
  const start = datePeriodStart(parts, period);
  return bins.get(start) ?? formatDatePeriodLabel(start, period);
}

interface GroupAcc {
  displayValues: string[];
  rows: Row[];
}

/** Unique implémentation des agrégats, partagée avec `pivot` (opération pivot.ts). */
export function computeAggregate(spec: AggregateSpec, rows: Row[]): string {
  if (spec.fn === 'count') return String(rows.length);

  const columnId = spec.columnId!;
  const rawValues = rows.map((r) => r.cells[columnId] ?? '');

  switch (spec.fn) {
    case 'countDistinct':
      return String(new Set(rawValues.filter((v) => v !== '')).size);
    case 'countNonEmpty':
      return String(rawValues.filter((v) => v !== '').length);
    case 'first':
      return rawValues.find((v) => v !== '') ?? '';
    case 'concat':
      return rawValues.filter((v) => v !== '').join(spec.separator ?? ', ');
    case 'sum':
    case 'avg':
    case 'min':
    case 'max':
    case 'median': {
      const nums = rawValues.map(parseTolerantNumber).filter((n): n is number => n !== null);
      if (nums.length === 0) return spec.fn === 'sum' ? '0' : '';
      if (spec.fn === 'sum') return formatComputedNumber(nums.reduce((a, b) => a + b, 0));
      if (spec.fn === 'avg') return formatComputedNumber(nums.reduce((a, b) => a + b, 0) / nums.length);
      if (spec.fn === 'min') return formatComputedNumber(minMax(nums).min);
      if (spec.fn === 'max') return formatComputedNumber(minMax(nums).max);
      const sorted = [...nums].sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      const median = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
      return formatComputedNumber(median);
    }
  }
}

function cartesian(lists: string[][]): string[][] {
  return lists.reduce<string[][]>((acc, list) => acc.flatMap((prefix) => list.map((v) => [...prefix, v])), [[]]);
}

/** Calcule la table de synthèse (regroupement + agrégats + binning). Exporté pour être réutilisé tel quel par les blocs `chart`/`table` d'un ReportSpec — une seule implémentation de l'agrégation dans tout le projet. */
export function computeSummarizeTable(
  table: Table,
  params: SummarizeParams,
  ctx?: ApplyContext,
): { columns: Column[]; rows: Row[]; groupCount: number } {
  const binsByColumn = new Map<ColumnId, BinSet>();
  const dateBinsByColumn = new Map<ColumnId, DateBins>();
  for (const g of params.groupBy) {
    if (!g.binning) continue;
    if (g.binning.kind === 'date_period') {
      const rawValues = table.rows.map((r) => r.cells[g.columnId] ?? '');
      dateBinsByColumn.set(g.columnId, computeDateBins(rawValues, g.binning.period));
    } else {
      const values = table.rows.map((r) => parseTolerantNumber(r.cells[g.columnId] ?? '')).filter((n): n is number => n !== null);
      binsByColumn.set(g.columnId, computeBins(values, g.binning));
    }
  }

  const groups = new Map<string, GroupAcc>();
  const order: string[] = [];

  for (const row of table.rows) {
    const parts = params.groupBy.map((g) => {
      const raw = row.cells[g.columnId] ?? '';
      if (g.binning?.kind === 'date_period') {
        const label = dateBinLabelFor(raw, g.binning.period, dateBinsByColumn.get(g.columnId)!);
        return { compareKey: label, displayValue: label };
      }
      if (g.binning) {
        const bins = binsByColumn.get(g.columnId)!;
        const label = binLabelFor(raw, bins);
        return { compareKey: label, displayValue: label };
      }
      return { compareKey: normalizeKeyValue(raw, g.normalization), displayValue: raw };
    });
    const key = JSON.stringify(parts.map((p) => p.compareKey));
    let acc = groups.get(key);
    if (!acc) {
      acc = { displayValues: parts.map((p) => p.displayValue), rows: [] };
      groups.set(key, acc);
      order.push(key);
    }
    acc.rows.push(row);
  }

  const binnedIndices = params.groupBy.map((g, i) => (g.binning ? i : -1)).filter((i) => i !== -1);

  let finalKeyOrder: string[];
  if (binnedIndices.length === 0) {
    finalKeyOrder = order;
  } else {
    const othersSeen = new Map<string, string[]>();
    for (const key of order) {
      const parts: string[] = JSON.parse(key);
      const otherKey = JSON.stringify(parts.filter((_, i) => !binnedIndices.includes(i)));
      if (!othersSeen.has(otherKey)) othersSeen.set(otherKey, parts);
    }

    const binLabelLists = binnedIndices.map((i) => {
      const g = params.groupBy[i];
      if (g.binning?.kind === 'date_period') return [...(dateBinsByColumn.get(g.columnId)?.values() ?? [])];
      return (binsByColumn.get(g.columnId)?.bins ?? []).map((b) => b.label);
    });
    const combos = cartesian(binLabelLists);

    finalKeyOrder = [];
    const placed = new Set<string>();
    for (const template of othersSeen.values()) {
      for (const combo of combos) {
        const full = [...template];
        binnedIndices.forEach((idx, k) => {
          full[idx] = combo[k];
        });
        const key = JSON.stringify(full);
        if (!groups.has(key)) groups.set(key, { displayValues: full, rows: [] });
        finalKeyOrder.push(key);
        placed.add(key);
      }
    }
    // Groupes réels dont la valeur binnée n'est pas une tranche numérique connue
    // (ex. "(non numérique)", "hors plage") : conservés, ajoutés après les tranches régulières.
    for (const key of order) {
      if (!placed.has(key)) finalKeyOrder.push(key);
    }
  }

  const outputColumns: Column[] = [
    ...params.groupBy.map((g) => ({ id: nextColumnId(ctx), name: columnName(table, g.columnId), hidden: false })),
    ...params.aggregates.map((a) => ({ id: nextColumnId(ctx), name: a.asName, hidden: false })),
  ];

  const outputRows: Row[] = finalKeyOrder.map((key) => {
    const acc = groups.get(key)!;
    const cells: Record<string, string> = {};
    params.groupBy.forEach((_, i) => {
      cells[outputColumns[i].id] = acc.displayValues[i];
    });
    params.aggregates.forEach((a, i) => {
      cells[outputColumns[params.groupBy.length + i].id] = computeAggregate(a, acc.rows);
    });
    // Identifiant déterministe dérivé de la clé de groupe, jamais `createId()` : `replay()` rejoue
    // tout le pipeline à chaque modification, et une étape posée après celle-ci (`delete_rows`,
    // `edit_cells`) référence ses lignes par `RowId` — un identifiant aléatoire changerait à
    // chaque rejeu et l'étape suivante ne retrouverait plus aucune ligne, sans erreur visible.
    return { id: `grp:${key}`, cells };
  });

  return { columns: outputColumns, rows: outputRows, groupCount: outputRows.length };
}

// Exportés : réutilisés tels quels par `reportSpec.ts` pour le champ `summarize` d'un bloc
// `chart` — un ReportSpec est portable par nom exactement comme une Recipe, pas de format parallèle.
export interface PortableGroupByColumn {
  name: string;
  normalization: KeyNormalization;
  binning?: BinningMode;
}

export interface PortableAggregateSpec {
  fn: AggFn;
  name?: string;
  asName: string;
  separator?: string;
}

export interface PortableSummarizeParams {
  groupBy: PortableGroupByColumn[];
  aggregates: PortableAggregateSpec[];
}

export const summarizeDefinition: OperationDefinition<SummarizeParams> = {
  type: 'summarize',

  apply(table: Table, params: SummarizeParams, ctx?: ApplyContext) {
    const { columns, rows, groupCount } = computeSummarizeTable(table, params, ctx);
    return {
      table: { ...table, columns, rows },
      report: makeReport({
        rowsIn: table.rows.length,
        rowsOut: rows.length,
        notes: [`${groupCount} groupe(s) calculé(s) depuis ${table.rows.length} ligne(s)`],
      }),
    };
  },

  toPortable(params: SummarizeParams, tableBeforeStep: Table): PortableParams {
    const columnNames: string[] = [];
    const groupBy: PortableGroupByColumn[] = params.groupBy.map((g) => {
      const name = columnName(tableBeforeStep, g.columnId);
      columnNames.push(name);
      return { name, normalization: g.normalization, binning: g.binning };
    });
    const aggregates: PortableAggregateSpec[] = params.aggregates.map((a) => {
      if (!a.columnId) return { fn: a.fn, asName: a.asName, separator: a.separator };
      const name = columnName(tableBeforeStep, a.columnId);
      columnNames.push(name);
      return { fn: a.fn, name, asName: a.asName, separator: a.separator };
    });
    return { params: { groupBy, aggregates }, columnNames: [...new Set(columnNames)] };
  },

  rebind(portableParams: unknown, nameToId: Record<string, ColumnId>): SummarizeParams {
    const p = portableParams as PortableSummarizeParams;
    return {
      groupBy: p.groupBy.map((g) => ({ columnId: resolveId(nameToId, g.name), normalization: g.normalization, binning: g.binning })),
      aggregates: p.aggregates.map((a) => ({
        fn: a.fn,
        asName: a.asName,
        separator: a.separator,
        columnId: a.name ? resolveId(nameToId, a.name) : undefined,
      })),
    };
  },
};
