import { parseDateTimestamp } from './dateParse.ts';
import { bagDistance, jaroWinklerSimilarity, levenshteinDistanceWithin, tokenSortedKey } from './fuzzy.ts';
import { normalizeForComparison } from './normalize.ts';
import { formatComputedNumber, parseTolerantNumber } from './numberParse.ts';
import type { ColumnId, Row, RowId, Table } from './types.ts';

export type DedupMode = 'exact' | 'normalized' | 'fuzzy';

/** Réglages du mode `fuzzy` (doublons approchés). */
export interface FuzzyDedupOptions {
  /** Score minimal (0-100) pour que deux lignes soient considérées comme doublons. */
  threshold: number;
  /** Ordre des mots indifférent (« FOTSO Bonito » = « Bonito Fotso »). */
  tokenized: boolean;
  /**
   * Colonnes qui doivent être identiques (après normalisation) pour que deux lignes soient
   * comparées (ex. la ville : jamais deux personnes de villes différentes).
   */
  blockingColumnIds?: ColumnId[];
}

export const DEFAULT_FUZZY_DEDUP: FuzzyDedupOptions = { threshold: 85, tokenized: true };

export interface DuplicateGroup {
  key: string;
  rows: Row[];
  /** Mode `fuzzy` seulement : plus faible score (0-100) parmi les rapprochements qui ont formé le groupe. */
  score?: number;
}

const KEY_SEPARATOR = '\u0001'; // ne pas changer : les clés de groupe sont stockées dans les groupOverrides des pipelines enregistrés

function buildKey(row: Row, keyColumnIds: ColumnId[], mode: DedupMode): string {
  return keyColumnIds.map((id) => (mode === 'exact' ? (row.cells[id] ?? '') : normalizeForComparison(row.cells[id] ?? ''))).join(KEY_SEPARATOR);
}

export function groupRowsByKey(rows: Row[], keyColumnIds: ColumnId[], mode: DedupMode): Map<string, Row[]> {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const key = buildKey(row, keyColumnIds, mode);
    const bucket = groups.get(key);
    if (bucket) bucket.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

/** Seuls les groupes de 2 lignes ou plus sont des doublons. */
export function computeDuplicateGroups(table: Table, keyColumnIds: ColumnId[], mode: DedupMode, fuzzy?: FuzzyDedupOptions): DuplicateGroup[] {
  if (keyColumnIds.length === 0) return [];
  if (mode === 'fuzzy') return computeFuzzyDuplicateGroups(table.rows, keyColumnIds, fuzzy ?? DEFAULT_FUZZY_DEDUP);
  const groups = groupRowsByKey(table.rows, keyColumnIds, mode);
  const result: DuplicateGroup[] = [];
  for (const [key, rows] of groups) {
    if (rows.length > 1) result.push({ key, rows });
  }
  return result;
}

/** Texte comparé en mode approché : valeurs des clés normalisées, mots triés si `tokenized`. */
export function fuzzyComparisonText(row: Row, keyColumnIds: ColumnId[], tokenized: boolean): string {
  const joined = keyColumnIds.map((id) => row.cells[id] ?? '').join(' ');
  return tokenized ? tokenSortedKey(joined) : normalizeForComparison(joined);
}

/** Nombre de voisines comparées à chaque ligne après tri (voir `computeFuzzyDuplicateGroups`). */
export const FUZZY_WINDOW = 40;

/**
 * Doublons approchés : deux lignes sont liées si leur score >= seuil, les groupes sont les
 * composantes connexes. Seules les paires voisines après tri sont comparées (voisinage trié, deux
 * sens) : deux clés qui diffèrent à la fois au début et à la fin, séparées par beaucoup d'autres
 * clés, peuvent échapper — compromis assumé pour rester rapide sur de grosses tables (transitivité : A~B et B~C mettent A, B, C ensemble). Les lignes à clé
 * vide ne sont jamais doublons. Clé de groupe = texte comparé de sa première ligne (unique : deux
 * textes identiques ont un score de 100 et sont toujours dans le même groupe), donc déterministe.
 */
function computeFuzzyDuplicateGroups(rows: Row[], keyColumnIds: ColumnId[], options: FuzzyDedupOptions): DuplicateGroup[] {
  const threshold = Math.min(100, Math.max(0, options.threshold));
  const texts = rows.map((r) => fuzzyComparisonText(r, keyColumnIds, options.tokenized));
  const blocking = options.blockingColumnIds ?? [];

  // Union-find sur les index de lignes.
  const parent = rows.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const minScore = new Map<number, number>();
  const union = (a: number, b: number, score: number) => {
    const ra = find(a);
    const rb = find(b);
    const merged = Math.min(score, minScore.get(ra) ?? 100, minScore.get(rb) ?? 100);
    if (ra === rb) {
      minScore.set(ra, Math.min(minScore.get(ra) ?? 100, score));
      return;
    }
    // La racine est toujours le plus petit index : le groupe garde l'ordre de la table.
    const [root, child] = ra < rb ? [ra, rb] : [rb, ra];
    parent[child] = root;
    minScore.set(root, merged);
    minScore.delete(child);
  };

  // Voisinage trié : on ne compare chaque ligne qu'à ses FUZZY_WINDOW voisines après tri du texte
  // comparé (fautes en fin de clé), puis après tri du texte retourné (fautes en début de clé).
  // Linéaire en nombre de lignes — comparer toutes les paires prend des minutes dès 10 000 lignes.
  const blockKeys = rows.map((row) => (blocking.length > 0 ? blocking.map((id) => normalizeForComparison(row.cells[id] ?? '')).join(KEY_SEPARATOR) : ''));
  const candidates = rows.map((_, i) => i).filter((i) => texts[i] !== '');
  const reversed = texts.map((t) => [...t].reverse().join(''));
  // Score arrondi >= seuil  <=>  (JW + Lev) / 2 >= (seuil - 0,5) / 100. Comme JW <= 1, il faut
  // Lev >= 2t - 1, soit une distance <= (2 - 2t) × longueur : la distance par lettres (minorant bon
  // marché) écarte d'abord les paires sans espoir, puis Levenshtein s'arrête dès que la borne
  // (affinée par le JW calculé) est dépassée. Résultat identique au calcul complet, en bien plus rapide.
  const t = (threshold - 0.5) / 100;
  const EPS = 1e-9;
  const compare = (i: number, j: number) => {
    if (blockKeys[i] !== blockKeys[j]) return;
    const a = texts[i];
    const b = texts[j];
    if (a === b) {
      union(i, j, 100);
      return;
    }
    const maxLen = Math.max(a.length, b.length);
    const kMax = Math.floor((2 - 2 * t) * maxLen + EPS);
    if (Math.abs(a.length - b.length) > kMax || bagDistance(a, b) > kMax) return;
    const jw = jaroWinklerSimilarity(a, b);
    const k = Math.floor((1 - 2 * t + jw) * maxLen + EPS);
    const d = levenshteinDistanceWithin(a, b, k);
    if (d > k) return;
    const score = Math.round(((jw + (1 - d / maxLen)) / 2) * 100);
    if (score >= threshold) union(i, j, score);
  };
  for (const sortText of [texts, reversed]) {
    const order = [...candidates].sort((a, b) => {
      if (blockKeys[a] !== blockKeys[b]) return blockKeys[a] < blockKeys[b] ? -1 : 1;
      if (sortText[a] !== sortText[b]) return sortText[a] < sortText[b] ? -1 : 1;
      return a - b;
    });
    for (let x = 0; x < order.length; x++) {
      for (let y = x + 1; y < Math.min(order.length, x + 1 + FUZZY_WINDOW); y++) {
        if (blockKeys[order[x]] !== blockKeys[order[y]]) break;
        compare(order[x], order[y]);
      }
    }
  }

  const members = new Map<number, number[]>();
  rows.forEach((_, i) => {
    const root = find(i);
    const list = members.get(root);
    if (list) list.push(i);
    else members.set(root, [i]);
  });
  const result: DuplicateGroup[] = [];
  for (const [root, idx] of [...members.entries()].sort((a, b) => a[0] - b[0])) {
    if (idx.length < 2) continue;
    result.push({ key: `~${texts[root]}`, rows: idx.map((i) => rows[i]), score: minScore.get(root) ?? 100 });
  }
  return result;
}

export function countFilledCells(row: Row): number {
  return Object.values(row.cells).filter((v) => v !== '').length;
}

/** Ligne la plus complète (moins de champs vides) ; en cas d'égalité, la première rencontrée. */
export function mostCompleteRow(rows: Row[]): Row {
  let best = rows[0];
  let bestCount = countFilledCells(best);
  for (const r of rows.slice(1)) {
    const count = countFilledCells(r);
    if (count > bestCount) {
      best = r;
      bestCount = count;
    }
  }
  return best;
}

/** Fusionne un groupe en une seule ligne : pour chaque colonne, la première valeur non vide dans l'ordre du groupe. */
export function mergeFirstNonEmpty(rows: Row[], columnIds: ColumnId[]): Row {
  const cells: Record<string, string> = {};
  for (const id of columnIds) {
    let value = '';
    for (const r of rows) {
      const v = r.cells[id] ?? '';
      if (v !== '') {
        value = v;
        break;
      }
    }
    cells[id] = value;
  }
  return { id: rows[0].id, cells };
}

/** Colonnes dont au moins une valeur diffère au sein du groupe (pour le surlignage dans l'UI). */
export function columnsThatDiffer(rows: Row[], columnIds: ColumnId[]): Set<ColumnId> {
  const differing = new Set<ColumnId>();
  for (const id of columnIds) {
    const first = rows[0].cells[id] ?? '';
    if (rows.some((r) => (r.cells[id] ?? '') !== first)) differing.add(id);
  }
  return differing;
}

// ---------------------------------------------------------------------------
// Règles de fusion par colonne et résolution d'un groupe (partagées par l'opération `deduplicate`
// et par l'aperçu de l'écran de revue : une seule implémentation, jamais recalculée côté UI).
// ---------------------------------------------------------------------------

/**
 * Règle qui décide de la valeur d'une colonne dans la ligne gardée d'un groupe de doublons.
 * Toutes les règles renvoient une valeur **existante** du groupe, telle qu'écrite (jamais
 * reformatée), sauf `sum` (valeur calculée) et `concat_distinct` (assemblage de valeurs existantes).
 * Une règle qui ne trouve rien d'applicable (aucun nombre lisible, aucune valeur prioritaire
 * présente…) laisse la valeur de la ligne gardée telle quelle.
 */
export type MergeRule =
  | { kind: 'priority'; values: string[] }
  | { kind: 'first_nonempty' }
  | { kind: 'last_nonempty' }
  | { kind: 'max_number' }
  | { kind: 'min_number' }
  | { kind: 'sum' }
  | { kind: 'latest_date' }
  | { kind: 'earliest_date' }
  | { kind: 'longest' }
  | { kind: 'most_frequent' }
  | { kind: 'concat_distinct'; separator: string };

export type MergeRuleKind = MergeRule['kind'];

export interface ColumnMergeRule {
  columnId: ColumnId;
  rule: MergeRule;
}

/** Critère de choix de la ligne gardée (action `keep_by_column`). */
export interface KeepByCriterion {
  columnId: ColumnId;
  valueType: 'number' | 'date';
  direction: 'max' | 'min';
}

/** Valeur forcée à la main pour une cellule d'un groupe précis (clic dans l'écran de revue). */
export interface CellOverride {
  groupKey: string;
  columnId: ColumnId;
  value: string;
}

function numericValue(v: string): number | null {
  return parseTolerantNumber(v);
}

function dateValue(v: string): number | null {
  const t = parseDateTimestamp(v);
  return Number.isNaN(t) ? null : t;
}

/** Valeur extrême selon `read` ; à égalité, la première rencontrée. `null` si aucune valeur lisible. */
function pickExtreme(values: string[], read: (v: string) => number | null, direction: 'max' | 'min'): string | null {
  let best: string | null = null;
  let bestN = 0;
  for (const v of values) {
    const n = read(v);
    if (n === null) continue;
    if (best === null || (direction === 'max' ? n > bestN : n < bestN)) {
      best = v;
      bestN = n;
    }
  }
  return best;
}

/** Applique une règle aux valeurs d'une colonne dans l'ordre du groupe ; `null` = garder la valeur actuelle. */
export function applyMergeRule(values: string[], rule: MergeRule): string | null {
  const nonEmpty = values.filter((v) => v.trim() !== '');
  switch (rule.kind) {
    case 'priority': {
      const normalized = nonEmpty.map((v) => [normalizeForComparison(v), v] as const);
      for (const wanted of rule.values) {
        const key = normalizeForComparison(wanted);
        const hit = normalized.find(([n]) => n === key);
        if (hit) return hit[1];
      }
      return null;
    }
    case 'first_nonempty':
      return nonEmpty[0] ?? null;
    case 'last_nonempty':
      return nonEmpty.length > 0 ? nonEmpty[nonEmpty.length - 1] : null;
    case 'max_number':
      return pickExtreme(nonEmpty, numericValue, 'max');
    case 'min_number':
      return pickExtreme(nonEmpty, numericValue, 'min');
    case 'latest_date':
      return pickExtreme(nonEmpty, dateValue, 'max');
    case 'earliest_date':
      return pickExtreme(nonEmpty, dateValue, 'min');
    case 'sum': {
      let total = 0;
      let any = false;
      for (const v of nonEmpty) {
        const n = numericValue(v);
        if (n === null) continue;
        total += n;
        any = true;
      }
      return any ? formatComputedNumber(total) : null;
    }
    case 'longest': {
      let best: string | null = null;
      for (const v of nonEmpty) if (best === null || v.trim().length > best.trim().length) best = v;
      return best;
    }
    case 'most_frequent': {
      const counts = new Map<string, { value: string; count: number }>();
      for (const v of nonEmpty) {
        const key = normalizeForComparison(v);
        const entry = counts.get(key);
        if (entry) entry.count++;
        else counts.set(key, { value: v, count: 1 });
      }
      let best: { value: string; count: number } | null = null;
      for (const entry of counts.values()) if (best === null || entry.count > best.count) best = entry;
      return best?.value ?? null;
    }
    case 'concat_distinct': {
      const seen = new Set<string>();
      const parts: string[] = [];
      for (const v of nonEmpty) {
        const key = normalizeForComparison(v);
        if (seen.has(key)) continue;
        seen.add(key);
        parts.push(v.trim());
      }
      return parts.length > 0 ? parts.join(rule.separator) : null;
    }
  }
}

/** Ligne dont la colonne du critère est la plus grande/petite ; les valeurs illisibles perdent, à égalité la première. */
export function rowByCriterion(rows: Row[], criterion: KeepByCriterion): Row {
  const read = criterion.valueType === 'date' ? dateValue : numericValue;
  let best = rows[0];
  let bestN: number | null = read(best.cells[criterion.columnId] ?? '');
  for (const r of rows.slice(1)) {
    const n = read(r.cells[criterion.columnId] ?? '');
    if (n === null) continue;
    if (bestN === null || (criterion.direction === 'max' ? n > bestN : n < bestN)) {
      best = r;
      bestN = n;
    }
  }
  return best;
}

export type GroupAction =
  | 'keep_first'
  | 'keep_last'
  | 'keep_most_complete'
  | 'keep_by_column'
  | 'merge_first_nonempty'
  | 'flag_only'
  /** Faux positif (surtout en mode approché) : le groupe est laissé tel quel, sans marque. */
  | 'not_duplicate';

export interface GroupResolution {
  /** Ligne résultante (même `id` que la ligne gardée), ou `null` pour `flag_only`/`not_duplicate` (rien n'est fusionné). */
  result: Row | null;
  /** Lignes du groupe retirées de la table. */
  droppedRowIds: RowId[];
  /** Colonnes dont la valeur de la ligne résultante diffère de la ligne gardée d'origine. */
  changedColumnIds: ColumnId[];
}

/**
 * Résout un groupe de doublons : choisit la ligne gardée selon l'action, puis applique les règles
 * par colonne, puis les valeurs forcées à la main (qui priment sur tout). Pure, ne mute rien.
 */
export function resolveGroup(
  group: DuplicateGroup,
  action: GroupAction,
  columnIds: ColumnId[],
  options: { keepBy?: KeepByCriterion; columnRules?: ColumnMergeRule[]; cellOverrides?: CellOverride[] } = {},
): GroupResolution {
  if (action === 'flag_only' || action === 'not_duplicate') return { result: null, droppedRowIds: [], changedColumnIds: [] };

  let kept: Row;
  let cells: Record<string, string>;
  if (action === 'merge_first_nonempty') {
    kept = group.rows[0];
    cells = mergeFirstNonEmpty(group.rows, columnIds).cells;
  } else {
    if (action === 'keep_first') kept = group.rows[0];
    else if (action === 'keep_last') kept = group.rows[group.rows.length - 1];
    else if (action === 'keep_most_complete') kept = mostCompleteRow(group.rows);
    else kept = options.keepBy ? rowByCriterion(group.rows, options.keepBy) : group.rows[0];
    cells = { ...kept.cells };
  }

  for (const { columnId, rule } of options.columnRules ?? []) {
    const value = applyMergeRule(
      group.rows.map((r) => r.cells[columnId] ?? ''),
      rule,
    );
    if (value !== null) cells[columnId] = value;
  }
  for (const o of options.cellOverrides ?? []) {
    if (o.groupKey === group.key) cells[o.columnId] = o.value;
  }

  const changedColumnIds = Object.keys(cells).filter((id) => (cells[id] ?? '') !== (kept.cells[id] ?? ''));
  return {
    result: { id: kept.id, cells },
    droppedRowIds: group.rows.filter((r) => r.id !== kept.id).map((r) => r.id),
    changedColumnIds,
  };
}

const POSITIVE_TOKENS = new Set(['OUI', 'YES', 'VRAI', 'TRUE', '1', 'O', 'Y']);
const NEGATIVE_TOKENS = new Set(['NON', 'NO', 'FAUX', 'FALSE', '0', 'N']);

/**
 * Règle proposée par défaut pour chaque colonne (hors clés) dont la valeur diffère dans au moins
 * un groupe, d'après les valeurs présentes dans les lignes en doublon : oui/non -> la valeur positive en
 * priorité, date -> la plus récente, nombre -> le plus grand, texte -> 1re valeur non vide.
 * Simple proposition : l'utilisateur valide ou change chaque règle.
 */
export function suggestMergeRules(table: Table, groups: DuplicateGroup[], keyColumnIds: ColumnId[]): ColumnMergeRule[] {
  const keys = new Set(keyColumnIds);
  const candidates = table.columns.map((c) => c.id).filter((id) => !keys.has(id));
  const differing = new Set<ColumnId>();
  for (const g of groups) for (const id of columnsThatDiffer(g.rows, candidates)) differing.add(id);

  const groupRows = groups.flatMap((g) => g.rows);
  const rules: ColumnMergeRule[] = [];
  for (const columnId of candidates) {
    if (!differing.has(columnId)) continue;
    const distinct = [...new Set(groupRows.map((r) => (r.cells[columnId] ?? '').trim()).filter((v) => v !== ''))];
    const normalizedDistinct = new Set(distinct.map(normalizeForComparison));
    const isYesNo =
      normalizedDistinct.size > 0 && normalizedDistinct.size <= 2 && [...normalizedDistinct].every((v) => POSITIVE_TOKENS.has(v) || NEGATIVE_TOKENS.has(v));
    let rule: MergeRule;
    if (isYesNo) {
      const positives = distinct.filter((v) => POSITIVE_TOKENS.has(normalizeForComparison(v)));
      const negatives = distinct.filter((v) => !POSITIVE_TOKENS.has(normalizeForComparison(v)));
      rule = { kind: 'priority', values: dedupeNormalized([...positives, ...negatives]) };
    } else if (distinct.every((v) => !Number.isNaN(parseDateTimestamp(v)))) {
      rule = { kind: 'latest_date' };
    } else if (distinct.every((v) => parseTolerantNumber(v) !== null)) {
      rule = { kind: 'max_number' };
    } else {
      rule = { kind: 'first_nonempty' };
    }
    rules.push({ columnId, rule });
  }
  return rules;
}

function dedupeNormalized(values: string[]): string[] {
  const seen = new Set<string>();
  return values.filter((v) => {
    const k = normalizeForComparison(v);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
