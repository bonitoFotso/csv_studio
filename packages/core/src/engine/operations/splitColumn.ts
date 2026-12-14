import { nextColumnId } from '../ids.ts';
import type { ApplyContext, Column, ColumnId, OperationDefinition, Table } from '../types.ts';
import { columnName, makeReport, resolveId } from './reportUtil.ts';

/**
 * Découpe une colonne en plusieurs nouvelles colonnes, insérées juste après elle :
 * - `separator` : coupe sur un séparateur littéral ; la dernière colonne reçoit tout le reste
 *   (« Douala, Littoral, Cameroun » en 2 colonnes → « Douala » / « Littoral, Cameroun »), pour ne
 *   jamais perdre de texte en silence ;
 * - `pattern` : expression régulière à groupes de capture, un groupe par nouvelle colonne ; une
 *   valeur qui ne correspond pas laisse les nouvelles colonnes vides et est comptée dans le rapport.
 */
export interface SplitColumnParams {
  columnId: ColumnId;
  mode: 'separator' | 'pattern';
  separator?: string;
  pattern?: string;
  /** Une entrée par nouvelle colonne (au moins une). */
  names: string[];
  /** Si faux, la colonne d'origine est supprimée après découpage. */
  keepOriginal: boolean;
  /** Enlève les espaces autour de chaque morceau (vrai par défaut dans l'UI). */
  trim: boolean;
}

export function splitValue(value: string, params: Pick<SplitColumnParams, 'mode' | 'separator' | 'pattern' | 'names' | 'trim'>, re?: RegExp): string[] | null {
  const n = params.names.length;
  let parts: string[];
  if (params.mode === 'separator') {
    const sep = params.separator ?? '';
    if (sep === '') {
      parts = [value];
    } else {
      const all = value.split(sep);
      parts = all.length > n ? [...all.slice(0, n - 1), all.slice(n - 1).join(sep)] : all;
    }
  } else {
    const m = (re ?? new RegExp(params.pattern ?? '', 'u')).exec(value);
    if (!m) return null;
    parts = m.slice(1, n + 1).map((p) => p ?? '');
  }
  const out = Array.from({ length: n }, (_, i) => parts[i] ?? '');
  return params.trim ? out.map((p) => p.trim()) : out;
}

export function compileSplitPattern(pattern: string): RegExp {
  try {
    return new RegExp(pattern, 'u');
  } catch {
    throw new Error(`Motif invalide : ${pattern}`);
  }
}

export const splitColumnDefinition: OperationDefinition<SplitColumnParams> = {
  type: 'split_column',

  apply(table: Table, params: SplitColumnParams, ctx?: ApplyContext) {
    const index = table.columns.findIndex((c) => c.id === params.columnId);
    if (index === -1) throw new Error(`Colonne introuvable: ${params.columnId}`);
    if (params.names.length === 0) throw new Error('Le découpage doit produire au moins une colonne.');
    if (params.mode === 'separator' && !params.separator) throw new Error('Séparateur vide.');
    const re = params.mode === 'pattern' ? compileSplitPattern(params.pattern ?? '') : undefined;

    const newColumns: Column[] = params.names.map((name) => ({ id: nextColumnId(ctx), name, hidden: false }));
    const columns = [...table.columns];
    columns.splice(index + 1, 0, ...newColumns);
    if (!params.keepOriginal) columns.splice(index, 1);

    let unmatched = 0;
    const rows = table.rows.map((r) => {
      const value = r.cells[params.columnId] ?? '';
      const parts = splitValue(value, params, re);
      if (!parts && value !== '') unmatched++;
      const cells = { ...r.cells };
      newColumns.forEach((c, i) => {
        cells[c.id] = parts?.[i] ?? '';
      });
      if (!params.keepOriginal) delete cells[params.columnId];
      return { ...r, cells };
    });

    const notes: string[] = [];
    if (unmatched > 0) notes.push(`${unmatched} valeur(s) ne correspondent pas au motif : nouvelles colonnes laissées vides.`);
    return {
      table: { ...table, columns, rows },
      report: makeReport({ rowsIn: table.rows.length, rowsOut: rows.length, unmatched: params.mode === 'pattern' ? unmatched : undefined, notes }),
    };
  },

  toPortable(params, tableBeforeStep) {
    const name = columnName(tableBeforeStep, params.columnId);
    const { columnId: _ignored, ...rest } = params;
    return { params: { ...rest, columnName: name }, columnNames: [name] };
  },

  rebind(portableParams, nameToId) {
    const { columnName: name, ...rest } = portableParams as Omit<SplitColumnParams, 'columnId'> & { columnName: string };
    return { ...rest, columnId: resolveId(nameToId, name) };
  },
};
