import { nextColumnId } from '../ids.ts';
import type { ApplyContext, ColumnId, OperationDefinition, Row, Table } from '../types.ts';
import { columnName, makeReport, resolveId } from './reportUtil.ts';

/**
 * Inverse du tableau croisé : les colonnes `columnIds` (ex. « Janvier », « Février »…) deviennent
 * des lignes, avec deux nouvelles colonnes — le nom de la colonne d'origine et sa valeur. Les
 * autres colonnes sont recopiées sur chaque ligne produite.
 *
 * `RowId` déterministe : `<id de la ligne source>:<ColumnId dépivotée>`.
 */
export interface UnpivotParams {
  columnIds: ColumnId[];
  keyName: string;
  valueName: string;
  /** Ne produit pas de ligne pour une cellule vide. */
  dropEmpty: boolean;
}

export const unpivotDefinition: OperationDefinition<UnpivotParams> = {
  type: 'unpivot',

  apply(table: Table, params: UnpivotParams, ctx?: ApplyContext) {
    const byId = new Map(table.columns.map((c) => [c.id, c]));
    for (const id of params.columnIds) if (!byId.has(id)) throw new Error(`Colonne introuvable: ${id}`);
    if (params.columnIds.length === 0) throw new Error('Aucune colonne à dépivoter.');

    const melted = new Set(params.columnIds);
    const kept = table.columns.filter((c) => !melted.has(c.id));
    const keyId = nextColumnId(ctx);
    const valueId = nextColumnId(ctx);
    const columns = [...kept, { id: keyId, name: params.keyName, hidden: false }, { id: valueId, name: params.valueName, hidden: false }];

    const rows: Row[] = [];
    let skipped = 0;
    for (const r of table.rows) {
      const base: Record<ColumnId, string> = {};
      for (const c of kept) base[c.id] = r.cells[c.id] ?? '';
      for (const id of params.columnIds) {
        const value = r.cells[id] ?? '';
        if (params.dropEmpty && value.trim() === '') {
          skipped++;
          continue;
        }
        rows.push({ id: `${r.id}:${id}`, cells: { ...base, [keyId]: byId.get(id)!.name, [valueId]: value } });
      }
    }

    const notes = skipped > 0 ? [`${skipped} cellule(s) vide(s) ignorée(s).`] : [];
    return {
      table: { ...table, columns, rows },
      report: makeReport({
        rowsIn: table.rows.length,
        rowsOut: rows.length,
        rowsAdded: Math.max(0, rows.length - table.rows.length),
        rowsRemoved: Math.max(0, table.rows.length - rows.length),
        notes,
      }),
    };
  },

  toPortable(params, tableBeforeStep) {
    const names = params.columnIds.map((id) => columnName(tableBeforeStep, id));
    return { params: { columnNames: names, keyName: params.keyName, valueName: params.valueName, dropEmpty: params.dropEmpty }, columnNames: names };
  },

  rebind(portableParams, nameToId) {
    const p = portableParams as { columnNames: string[]; keyName: string; valueName: string; dropEmpty: boolean };
    return { columnIds: p.columnNames.map((n) => resolveId(nameToId, n)), keyName: p.keyName, valueName: p.valueName, dropEmpty: p.dropEmpty };
  },
};
