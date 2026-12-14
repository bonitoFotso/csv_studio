import type { ColumnId, OperationDefinition, Table } from '../types.ts';
import { columnName, makeReport, resolveId } from './reportUtil.ts';

/**
 * Remplit les cellules vides (ou faites uniquement d'espaces) des colonnes choisies :
 * - `previous` : avec la dernière valeur non vide rencontrée plus haut dans la même colonne (cas
 *   typique des exports Excel aux cellules fusionnées) ; une cellule vide en tête reste vide ;
 * - `constant` : avec une valeur fixe ;
 * - `column` : avec la valeur de la même ligne dans une autre colonne.
 * Ne touche jamais une cellule non vide.
 */
export interface FillEmptyParams {
  columnIds: ColumnId[];
  mode: 'previous' | 'constant' | 'column';
  value?: string;
  sourceColumnId?: ColumnId;
}

const isEmpty = (v: string | undefined) => (v ?? '').trim() === '';

export const fillEmptyDefinition: OperationDefinition<FillEmptyParams> = {
  type: 'fill_empty',

  apply(table: Table, params: FillEmptyParams) {
    const known = new Set(table.columns.map((c) => c.id));
    for (const id of params.columnIds) if (!known.has(id)) throw new Error(`Colonne introuvable: ${id}`);
    if (params.mode === 'column' && (!params.sourceColumnId || !known.has(params.sourceColumnId))) {
      throw new Error(`Colonne source introuvable: ${params.sourceColumnId ?? '(aucune)'}`);
    }

    const last = new Map<ColumnId, string>();
    let rowsModified = 0;
    let cellsFilled = 0;
    const rows = table.rows.map((r) => {
      let cells: Record<ColumnId, string> | null = null;
      for (const id of params.columnIds) {
        const current = r.cells[id];
        if (!isEmpty(current)) {
          if (params.mode === 'previous') last.set(id, current);
          continue;
        }
        let fill: string | undefined;
        if (params.mode === 'previous') fill = last.get(id);
        else if (params.mode === 'constant') fill = params.value ?? '';
        else fill = r.cells[params.sourceColumnId!] ?? '';
        if (fill === undefined || fill === '' || fill === current) continue;
        cells ??= { ...r.cells };
        cells[id] = fill;
        cellsFilled++;
      }
      if (!cells) return r;
      rowsModified++;
      return { ...r, cells };
    });

    return {
      table: { ...table, rows },
      report: makeReport({ rowsIn: table.rows.length, rowsOut: rows.length, rowsModified, notes: [`${cellsFilled} cellule(s) remplie(s).`] }),
    };
  },

  toPortable(params, tableBeforeStep) {
    const names = params.columnIds.map((id) => columnName(tableBeforeStep, id));
    const sourceColumnName = params.sourceColumnId ? columnName(tableBeforeStep, params.sourceColumnId) : undefined;
    return {
      params: { columnNames: names, mode: params.mode, value: params.value, sourceColumnName },
      columnNames: sourceColumnName ? [...names, sourceColumnName] : names,
    };
  },

  rebind(portableParams, nameToId) {
    const p = portableParams as { columnNames: string[]; mode: FillEmptyParams['mode']; value?: string; sourceColumnName?: string };
    return {
      columnIds: p.columnNames.map((n) => resolveId(nameToId, n)),
      mode: p.mode,
      value: p.value,
      sourceColumnId: p.sourceColumnName ? resolveId(nameToId, p.sourceColumnName) : undefined,
    };
  },
};
