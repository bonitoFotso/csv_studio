import { nextColumnId } from '../ids.ts';
import {
  computeDuplicateGroups,
  resolveGroup,
  type CellOverride,
  type ColumnMergeRule,
  type DedupMode,
  type FuzzyDedupOptions,
  type GroupAction,
  type KeepByCriterion,
  type MergeRule,
} from '../dedupe.ts';
import type { ApplyContext, Column, ColumnId, OperationDefinition, Row, RowId, Table } from '../types.ts';
import { columnName, makeReport, resolveId } from './reportUtil.ts';

export type DedupAction = GroupAction;

export interface DeduplicateParams {
  keyColumnIds: ColumnId[];
  mode: DedupMode;
  /** Réglages du mode `fuzzy` (seuil, ordre des mots, colonnes de blocage). */
  fuzzy?: FuzzyDedupOptions;
  action: DedupAction;
  flagColumnName?: string;
  /** Action différente pour un groupe précis (clé de comparaison -> action), pour les décisions au cas par cas dans l'écran de revue. */
  groupOverrides?: { groupKey: string; action: DedupAction }[];
  /** Critère de l'action `keep_by_column` (ligne gardée = valeur max/min d'une colonne nombre ou date). */
  keepBy?: KeepByCriterion;
  /** Règles par colonne appliquées à la ligne gardée de chaque groupe (sauf `flag_only`). */
  columnRules?: ColumnMergeRule[];
  /** Valeurs forcées à la main pour une cellule d'un groupe ; priment sur les règles. */
  cellOverrides?: CellOverride[];
  /** Si renseigné, ajoute une colonne de ce nom : nombre de lignes du groupe d'origine (1 pour une ligne unique). */
  countColumnName?: string;
}

function resolveAction(groupKey: string, params: DeduplicateParams): DedupAction {
  return params.groupOverrides?.find((o) => o.groupKey === groupKey)?.action ?? params.action;
}

/** Plan de dédoublonnage, sans construire la table : partagé par `apply` et par l'écran de revue (lignes supprimées à archiver). */
export function planDeduplication(table: Table, params: DeduplicateParams) {
  const groups = computeDuplicateGroups(table, params.keyColumnIds, params.mode, params.fuzzy);
  const columnIds = table.columns.map((c) => c.id);

  const flaggedRowIds = new Set<RowId>();
  const droppedRowIds = new Set<RowId>();
  const replacements = new Map<RowId, Row>();
  const groupSizeByRowId = new Map<RowId, number>();
  let modifiedCount = 0;

  for (const group of groups) {
    const action = resolveAction(group.key, params);
    if (action === 'not_duplicate') continue;
    for (const r of group.rows) groupSizeByRowId.set(r.id, group.rows.length);
    if (action === 'flag_only') {
      for (const r of group.rows) flaggedRowIds.add(r.id);
      continue;
    }
    const resolution = resolveGroup(group, action, columnIds, {
      keepBy: params.keepBy,
      columnRules: params.columnRules,
      cellOverrides: params.cellOverrides,
    });
    for (const id of resolution.droppedRowIds) droppedRowIds.add(id);
    if (resolution.result && resolution.changedColumnIds.length > 0) {
      replacements.set(resolution.result.id, resolution.result);
      modifiedCount++;
    }
  }

  return { groups, flaggedRowIds, droppedRowIds, replacements, groupSizeByRowId, modifiedCount };
}

export const deduplicateDefinition: OperationDefinition<DeduplicateParams> = {
  type: 'deduplicate',

  apply(table: Table, params: DeduplicateParams, ctx?: ApplyContext) {
    const { groups, flaggedRowIds, droppedRowIds, replacements, groupSizeByRowId, modifiedCount } = planDeduplication(table, params);

    let columns: Column[] = table.columns;
    let flagColumnId: string | null = null;
    if (flaggedRowIds.size > 0) {
      flagColumnId = nextColumnId(ctx);
      columns = [...columns, { id: flagColumnId, name: params.flagColumnName?.trim() || '_doublon', hidden: false }];
    }
    const countName = params.countColumnName?.trim();
    let countColumnId: string | null = null;
    if (countName) {
      countColumnId = nextColumnId(ctx);
      columns = [...columns, { id: countColumnId, name: countName, hidden: false }];
    }

    const rows = table.rows
      .filter((r) => !droppedRowIds.has(r.id))
      .map((r) => {
        const base = replacements.get(r.id) ?? r;
        if (!flagColumnId && !countColumnId) return base;
        const cells = { ...base.cells };
        if (flagColumnId) cells[flagColumnId] = flaggedRowIds.has(r.id) ? 'oui' : '';
        if (countColumnId) cells[countColumnId] = String(groupSizeByRowId.get(r.id) ?? 1);
        return { ...base, cells };
      });

    return {
      table: { ...table, columns, rows },
      report: makeReport({
        rowsIn: table.rows.length,
        rowsOut: rows.length,
        rowsRemoved: table.rows.length - rows.length,
        rowsModified: modifiedCount,
        notes: [
          `${groups.length} groupe(s) de doublons détecté(s) sur ${table.rows.length} lignes${params.mode === 'fuzzy' ? ` (approché, seuil ${params.fuzzy?.threshold ?? 85})` : ''}`,
          ...(flagColumnId ? [`${flaggedRowIds.size} ligne(s) marquée(s) dans « ${params.flagColumnName?.trim() || '_doublon'} »`] : []),
          ...(params.columnRules?.length ? [`${params.columnRules.length} règle(s) de fusion par colonne`] : []),
          ...(params.cellOverrides?.length ? [`${params.cellOverrides.length} valeur(s) choisie(s) à la main`] : []),
        ],
      }),
    };
  },

  toPortable(params, tableBeforeStep) {
    const names = params.keyColumnIds.map((id) => columnName(tableBeforeStep, id));
    const keepBy = params.keepBy
      ? { columnName: columnName(tableBeforeStep, params.keepBy.columnId), valueType: params.keepBy.valueType, direction: params.keepBy.direction }
      : undefined;
    const columnRules = params.columnRules?.map((r) => ({ columnName: columnName(tableBeforeStep, r.columnId), rule: r.rule }));
    const cellOverrides = params.cellOverrides?.map((o) => ({ groupKey: o.groupKey, columnName: columnName(tableBeforeStep, o.columnId), value: o.value }));
    const blockingNames = params.fuzzy?.blockingColumnIds?.map((id) => columnName(tableBeforeStep, id));
    const fuzzy = params.fuzzy
      ? { threshold: params.fuzzy.threshold, tokenized: params.fuzzy.tokenized, ...(blockingNames ? { blockingColumnNames: blockingNames } : {}) }
      : undefined;
    const referenced = new Set([
      ...names,
      ...(blockingNames ?? []),
      ...(keepBy ? [keepBy.columnName] : []),
      ...(columnRules ?? []).map((r) => r.columnName),
      ...(cellOverrides ?? []).map((o) => o.columnName),
    ]);
    return {
      params: {
        keyColumnNames: names,
        mode: params.mode,
        fuzzy,
        action: params.action,
        flagColumnName: params.flagColumnName,
        groupOverrides: params.groupOverrides,
        keepBy,
        columnRules,
        cellOverrides,
        countColumnName: params.countColumnName,
      },
      columnNames: [...referenced],
    };
  },

  rebind(portableParams, nameToId) {
    const p = portableParams as {
      keyColumnNames: string[];
      mode: DedupMode;
      fuzzy?: { threshold: number; tokenized: boolean; blockingColumnNames?: string[] };
      action: DedupAction;
      flagColumnName?: string;
      groupOverrides?: DeduplicateParams['groupOverrides'];
      keepBy?: { columnName: string; valueType: KeepByCriterion['valueType']; direction: KeepByCriterion['direction'] };
      columnRules?: { columnName: string; rule: MergeRule }[];
      cellOverrides?: { groupKey: string; columnName: string; value: string }[];
      countColumnName?: string;
    };
    return {
      keyColumnIds: p.keyColumnNames.map((n) => resolveId(nameToId, n)),
      mode: p.mode,
      fuzzy: p.fuzzy
        ? {
            threshold: p.fuzzy.threshold,
            tokenized: p.fuzzy.tokenized,
            ...(p.fuzzy.blockingColumnNames ? { blockingColumnIds: p.fuzzy.blockingColumnNames.map((n) => resolveId(nameToId, n)) } : {}),
          }
        : undefined,
      action: p.action,
      flagColumnName: p.flagColumnName,
      groupOverrides: p.groupOverrides,
      keepBy: p.keepBy ? { columnId: resolveId(nameToId, p.keepBy.columnName), valueType: p.keepBy.valueType, direction: p.keepBy.direction } : undefined,
      columnRules: p.columnRules?.map((r) => ({ columnId: resolveId(nameToId, r.columnName), rule: r.rule })),
      cellOverrides: p.cellOverrides?.map((o) => ({ groupKey: o.groupKey, columnId: resolveId(nameToId, o.columnName), value: o.value })),
      countColumnName: p.countColumnName,
    };
  },
};
