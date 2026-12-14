import { nextColumnId } from '../ids.ts';
import type { ApplyContext, Column, ColumnId, OperationDefinition, Row, Table } from '../types.ts';
import { columnName, makeReport, resolveId } from './reportUtil.ts';
import { computeAggregate, type AggFn } from './summarize.ts';

/**
 * Tableau croisé : une ligne par combinaison des colonnes `rowKeyColumnIds`, une colonne par valeur
 * distincte de `pivotColumnId`, et à l'intersection l'agrégat (`computeAggregate`, la même
 * implémentation que `summarize`) de `valueColumnId` sur les lignes concernées. Une intersection
 * sans aucune ligne reste vide (jamais « 0 » inventé).
 *
 * Identifiants déterministes au rejeu : les colonnes-clés gardent leur `ColumnId` d'origine, les
 * colonnes de valeurs dérivent du préfixe de l'étape **et de la valeur pivot** (pas d'un rang) —
 * si la donnée change, une colonne « Douala » garde le même id et une `edit_cells` posée ensuite
 * continue de viser la bonne colonne. Lignes : `pvt:` + clé JSON des valeurs.
 */
export interface PivotParams {
  rowKeyColumnIds: ColumnId[];
  pivotColumnId: ColumnId;
  /** Absent seulement pour `count`. */
  valueColumnId?: ColumnId;
  fn: AggFn;
}

export const MAX_PIVOT_COLUMNS = 500;
export const EMPTY_PIVOT_LABEL = '(vide)';

export const pivotDefinition: OperationDefinition<PivotParams> = {
  type: 'pivot',

  apply(table: Table, params: PivotParams, ctx?: ApplyContext) {
    const byId = new Map(table.columns.map((c) => [c.id, c]));
    for (const id of [...params.rowKeyColumnIds, params.pivotColumnId]) if (!byId.has(id)) throw new Error(`Colonne introuvable: ${id}`);
    if (params.fn !== 'count' && (!params.valueColumnId || !byId.has(params.valueColumnId))) {
      throw new Error(`Colonne de valeurs introuvable: ${params.valueColumnId ?? '(aucune)'}`);
    }
    if (params.rowKeyColumnIds.includes(params.pivotColumnId)) throw new Error('La colonne pivot ne peut pas être aussi une colonne de regroupement.');

    const pivotValues = new Set<string>();
    const groups = new Map<string, { keyValues: string[]; byPivot: Map<string, Row[]> }>();
    for (const r of table.rows) {
      const keyValues = params.rowKeyColumnIds.map((id) => r.cells[id] ?? '');
      const key = JSON.stringify(keyValues);
      const pv = r.cells[params.pivotColumnId] ?? '';
      pivotValues.add(pv);
      let g = groups.get(key);
      if (!g) {
        g = { keyValues, byPivot: new Map() };
        groups.set(key, g);
      }
      let bucket = g.byPivot.get(pv);
      if (!bucket) {
        bucket = [];
        g.byPivot.set(pv, bucket);
      }
      bucket.push(r);
    }
    if (pivotValues.size > MAX_PIVOT_COLUMNS) {
      throw new Error(`La colonne pivot a ${pivotValues.size} valeurs distinctes : au plus ${MAX_PIVOT_COLUMNS} colonnes peuvent être créées.`);
    }

    const sortedValues = [...pivotValues].sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }));
    const prefix = nextColumnId(ctx);
    const keyColumns: Column[] = params.rowKeyColumnIds.map((id) => ({ ...byId.get(id)!, hidden: false }));
    const valueColumns: Column[] = sortedValues.map((v) => ({ id: `${prefix}:v:${v}`, name: v === '' ? EMPTY_PIVOT_LABEL : v, hidden: false }));
    const spec = { fn: params.fn, columnId: params.valueColumnId, asName: '' };

    const rows: Row[] = [];
    for (const [key, g] of groups) {
      const cells: Record<ColumnId, string> = {};
      params.rowKeyColumnIds.forEach((id, i) => {
        cells[id] = g.keyValues[i];
      });
      sortedValues.forEach((v, i) => {
        const bucket = g.byPivot.get(v);
        cells[valueColumns[i].id] = bucket ? computeAggregate(spec, bucket) : '';
      });
      rows.push({ id: `pvt:${key}`, cells });
    }

    return {
      table: { ...table, columns: [...keyColumns, ...valueColumns], rows },
      report: makeReport({
        rowsIn: table.rows.length,
        rowsOut: rows.length,
        rowsRemoved: Math.max(0, table.rows.length - rows.length),
        notes: [`${valueColumns.length} colonne(s) créée(s) depuis « ${byId.get(params.pivotColumnId)!.name} ».`],
      }),
    };
  },

  toPortable(params, tableBeforeStep) {
    const rowKeyNames = params.rowKeyColumnIds.map((id) => columnName(tableBeforeStep, id));
    const pivotName = columnName(tableBeforeStep, params.pivotColumnId);
    const valueName = params.valueColumnId ? columnName(tableBeforeStep, params.valueColumnId) : undefined;
    return {
      params: { rowKeyColumnNames: rowKeyNames, pivotColumnName: pivotName, valueColumnName: valueName, fn: params.fn },
      columnNames: [...rowKeyNames, pivotName, ...(valueName ? [valueName] : [])],
    };
  },

  rebind(portableParams, nameToId) {
    const p = portableParams as { rowKeyColumnNames: string[]; pivotColumnName: string; valueColumnName?: string; fn: AggFn };
    return {
      rowKeyColumnIds: p.rowKeyColumnNames.map((n) => resolveId(nameToId, n)),
      pivotColumnId: resolveId(nameToId, p.pivotColumnName),
      valueColumnId: p.valueColumnName ? resolveId(nameToId, p.valueColumnName) : undefined,
      fn: p.fn,
    };
  },
};
