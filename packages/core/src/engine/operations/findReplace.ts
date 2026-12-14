import type { ColumnId, OperationDefinition, Row, Table } from '../types.ts';
import { columnName, makeReport, resolveId } from './reportUtil.ts';

/**
 * Rechercher / remplacer dans les colonnes choisies (toutes si `columnIds` est vide) :
 * - `contains` : chaque occurrence du texte dans la cellule ;
 * - `whole` : la cellule entière doit être égale au texte ;
 * - `regex` : expression régulière, `$1`… utilisables dans le remplacement.
 */
export interface FindReplaceParams {
  /** Vide = toutes les colonnes de la table au moment de l'étape. */
  columnIds: ColumnId[];
  find: string;
  replace: string;
  mode: 'contains' | 'whole' | 'regex';
  caseSensitive: boolean;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Fonction de remplacement d'une cellule ; lève une erreur lisible si le motif est invalide. */
export function buildReplacer(params: Pick<FindReplaceParams, 'find' | 'replace' | 'mode' | 'caseSensitive'>): (value: string) => string {
  if (params.find === '') throw new Error('Texte à rechercher vide.');
  const flags = params.caseSensitive ? 'gu' : 'giu';
  if (params.mode === 'whole') {
    const target = params.caseSensitive ? params.find : params.find.toLocaleLowerCase('fr');
    return (v) => ((params.caseSensitive ? v : v.toLocaleLowerCase('fr')) === target ? params.replace : v);
  }
  let re: RegExp;
  try {
    re = new RegExp(params.mode === 'regex' ? params.find : escapeRegExp(params.find), flags);
  } catch {
    throw new Error(`Motif invalide : ${params.find}`);
  }
  // En mode texte, `$` dans le remplacement est littéral (pas de référence de groupe).
  const replacement = params.mode === 'regex' ? params.replace : params.replace.replace(/\$/g, '$$$$');
  return (v) => v.replace(re, replacement);
}

/** Compte les cellules et lignes que l'étape modifierait — pour l'aperçu de la boîte de dialogue. */
export function countFindReplace(table: Table, params: FindReplaceParams): { cells: number; rows: number } {
  const replacer = buildReplacer(params);
  const ids = params.columnIds.length > 0 ? params.columnIds : table.columns.map((c) => c.id);
  let cells = 0;
  let rows = 0;
  for (const r of table.rows) {
    let touched = false;
    for (const id of ids) {
      const v = r.cells[id] ?? '';
      if (replacer(v) !== v) {
        cells++;
        touched = true;
      }
    }
    if (touched) rows++;
  }
  return { cells, rows };
}

export const findReplaceDefinition: OperationDefinition<FindReplaceParams> = {
  type: 'find_replace',

  apply(table: Table, params: FindReplaceParams) {
    const known = new Set(table.columns.map((c) => c.id));
    for (const id of params.columnIds) if (!known.has(id)) throw new Error(`Colonne introuvable: ${id}`);
    const replacer = buildReplacer(params);
    const ids = params.columnIds.length > 0 ? params.columnIds : table.columns.map((c) => c.id);

    let cellsChanged = 0;
    let rowsModified = 0;
    const rows: Row[] = table.rows.map((r) => {
      let cells: Record<ColumnId, string> | null = null;
      for (const id of ids) {
        const v = r.cells[id] ?? '';
        const next = replacer(v);
        if (next === v) continue;
        cells ??= { ...r.cells };
        cells[id] = next;
        cellsChanged++;
      }
      if (!cells) return r;
      rowsModified++;
      return { ...r, cells };
    });

    return {
      table: { ...table, rows },
      report: makeReport({ rowsIn: table.rows.length, rowsOut: rows.length, rowsModified, notes: [`${cellsChanged} cellule(s) modifiée(s).`] }),
    };
  },

  toPortable(params, tableBeforeStep) {
    const names = params.columnIds.map((id) => columnName(tableBeforeStep, id));
    const { columnIds: _ignored, ...rest } = params;
    return { params: { ...rest, columnNames: names }, columnNames: names };
  },

  rebind(portableParams, nameToId) {
    const { columnNames, ...rest } = portableParams as Omit<FindReplaceParams, 'columnIds'> & { columnNames: string[] };
    return { ...rest, columnIds: columnNames.map((n) => resolveId(nameToId, n)) };
  },
};
