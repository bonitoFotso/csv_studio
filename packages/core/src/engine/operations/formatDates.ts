import { formatDateParts, parseDatePartsWithOrder } from '../dateParse.ts';
import type { ColumnId, OperationDefinition, Table } from '../types.ts';
import { columnName, makeReport, resolveId } from './reportUtil.ts';

/**
 * Réécrit les dates des colonnes choisies selon un gabarit (`formatDateParts`). Conversion
 * **explicite**, demandée par l'utilisateur : ce n'est pas un reformatage silencieux. Une valeur non
 * vide qui n'est pas une date reconnue reste intacte et est comptée dans le rapport.
 */
export interface FormatDatesParams {
  columnIds: ColumnId[];
  /** Gabarit de sortie, ex. `DD/MM/YYYY`, `YYYY-MM-DD`, `D MMMM YYYY`. */
  pattern: string;
  /** Ordre des valeurs à séparateurs dans la donnée d'origine (`dmy` par défaut, comme partout dans l'app). */
  sourceOrder: 'dmy' | 'mdy';
}

export const formatDatesDefinition: OperationDefinition<FormatDatesParams> = {
  type: 'format_dates',

  apply(table: Table, params: FormatDatesParams) {
    const known = new Set(table.columns.map((c) => c.id));
    for (const id of params.columnIds) if (!known.has(id)) throw new Error(`Colonne introuvable: ${id}`);
    if (!params.pattern.trim()) throw new Error('Gabarit de date vide.');

    let unparsed = 0;
    let rowsModified = 0;
    const rows = table.rows.map((r) => {
      let cells: Record<ColumnId, string> | null = null;
      for (const id of params.columnIds) {
        const value = r.cells[id] ?? '';
        if (value.trim() === '') continue;
        const parts = parseDatePartsWithOrder(value, params.sourceOrder);
        if (!parts) {
          unparsed++;
          continue;
        }
        const formatted = formatDateParts(parts, params.pattern);
        if (formatted === value) continue;
        cells ??= { ...r.cells };
        cells[id] = formatted;
      }
      if (!cells) return r;
      rowsModified++;
      return { ...r, cells };
    });

    const notes = unparsed > 0 ? [`${unparsed} valeur(s) non reconnue(s) comme date, laissée(s) intacte(s).`] : [];
    return {
      table: { ...table, rows },
      report: makeReport({ rowsIn: table.rows.length, rowsOut: rows.length, rowsModified, unmatched: unparsed, notes }),
    };
  },

  toPortable(params, tableBeforeStep) {
    const names = params.columnIds.map((id) => columnName(tableBeforeStep, id));
    return { params: { columnNames: names, pattern: params.pattern, sourceOrder: params.sourceOrder }, columnNames: names };
  },

  rebind(portableParams, nameToId) {
    const p = portableParams as { columnNames: string[]; pattern: string; sourceOrder?: 'dmy' | 'mdy' };
    return { columnIds: p.columnNames.map((n) => resolveId(nameToId, n)), pattern: p.pattern, sourceOrder: p.sourceOrder ?? 'dmy' };
  },
};
