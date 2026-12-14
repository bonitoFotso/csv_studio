import { createTableFromRows } from './table.ts';
import { normalizeKeyValue, type KeyNormalization } from './keyNormalize.ts';
import type { ColumnId, Row, Table } from './types.ts';

/**
 * Comparaison de deux versions d'un même fichier (ex. la liste de la semaine dernière et celle de
 * cette semaine). Les lignes sont appariées par une clé (une ou plusieurs colonnes de chaque côté),
 * les autres colonnes par leur **nom** — seules les colonnes présentes des deux côtés sont
 * comparées cellule par cellule. Aucune des deux tables n'est modifiée.
 *
 * Clé présente plusieurs fois d'un même côté : les occurrences sont appariées dans l'ordre
 * (1re avec 1re, 2e avec 2e…) et le nombre de clés en double est signalé, jamais ignoré.
 */
export interface CompareKeyPair {
  oldColumnId: ColumnId;
  newColumnId: ColumnId;
}

export interface CompareOptions {
  keyPairs: CompareKeyPair[];
  /** `text` : ignore casse, accents et espaces dans la clé et dans les valeurs comparées. */
  normalization: KeyNormalization;
}

export interface CellChange {
  column: string;
  oldValue: string;
  newValue: string;
}

export interface ModifiedRow {
  key: string;
  oldRow: Row;
  newRow: Row;
  changes: CellChange[];
}

export interface ComparisonResult {
  added: Row[];
  removed: Row[];
  modified: ModifiedRow[];
  unchanged: number;
  /** Noms des colonnes comparées (présentes des deux côtés, hors clé). */
  comparedColumns: string[];
  onlyInOld: string[];
  onlyInNew: string[];
  duplicateKeys: { old: number; new: number };
}

function keyOf(row: Row, ids: ColumnId[], normalization: KeyNormalization): string {
  return JSON.stringify(ids.map((id) => normalizeKeyValue(row.cells[id] ?? '', normalization)));
}

function displayKey(row: Row, ids: ColumnId[]): string {
  return ids.map((id) => row.cells[id] ?? '').join(' · ');
}

/** Regroupe les lignes par clé, en gardant l'ordre ; renvoie aussi le nombre de clés en double. */
function indexByKey(rows: Row[], ids: ColumnId[], normalization: KeyNormalization): { index: Map<string, Row[]>; duplicates: number } {
  const index = new Map<string, Row[]>();
  for (const r of rows) {
    const k = keyOf(r, ids, normalization);
    const list = index.get(k);
    if (list) list.push(r);
    else index.set(k, [r]);
  }
  let duplicates = 0;
  for (const list of index.values()) if (list.length > 1) duplicates++;
  return { index, duplicates };
}

export function compareTables(oldTable: Table, newTable: Table, options: CompareOptions): ComparisonResult {
  if (options.keyPairs.length === 0) throw new Error('Choisissez au moins une colonne clé.');
  const oldKeyIds = options.keyPairs.map((p) => p.oldColumnId);
  const newKeyIds = options.keyPairs.map((p) => p.newColumnId);
  for (const id of oldKeyIds) if (!oldTable.columns.some((c) => c.id === id)) throw new Error(`Colonne clé introuvable (ancienne version) : ${id}`);
  for (const id of newKeyIds) if (!newTable.columns.some((c) => c.id === id)) throw new Error(`Colonne clé introuvable (nouvelle version) : ${id}`);

  const newByName = new Map(newTable.columns.map((c) => [c.name, c.id]));
  const oldNames = new Set(oldTable.columns.map((c) => c.name));
  const keyOldSet = new Set(oldKeyIds);
  const keyNewSet = new Set(newKeyIds);
  const pairs = oldTable.columns
    .filter((c) => !keyOldSet.has(c.id) && newByName.has(c.name) && !keyNewSet.has(newByName.get(c.name)!))
    .map((c) => ({ name: c.name, oldId: c.id, newId: newByName.get(c.name)! }));

  const same = (a: string, b: string) => (options.normalization === 'none' ? a === b : normalizeKeyValue(a, options.normalization) === normalizeKeyValue(b, options.normalization));

  const oldIdx = indexByKey(oldTable.rows, oldKeyIds, options.normalization);
  const newIdx = indexByKey(newTable.rows, newKeyIds, options.normalization);

  const added: Row[] = [];
  const removed: Row[] = [];
  const modified: ModifiedRow[] = [];
  let unchanged = 0;

  for (const [k, newRows] of newIdx.index) {
    const oldRows = oldIdx.index.get(k) ?? [];
    newRows.forEach((newRow, i) => {
      const oldRow = oldRows[i];
      if (!oldRow) {
        added.push(newRow);
        return;
      }
      const changes: CellChange[] = [];
      for (const p of pairs) {
        const o = oldRow.cells[p.oldId] ?? '';
        const n = newRow.cells[p.newId] ?? '';
        if (!same(o, n)) changes.push({ column: p.name, oldValue: o, newValue: n });
      }
      if (changes.length > 0) modified.push({ key: displayKey(newRow, newKeyIds), oldRow, newRow, changes });
      else unchanged++;
    });
  }
  for (const [k, oldRows] of oldIdx.index) {
    const matched = newIdx.index.get(k)?.length ?? 0;
    removed.push(...oldRows.slice(matched));
  }

  return {
    added,
    removed,
    modified,
    unchanged,
    comparedColumns: pairs.map((p) => p.name),
    onlyInOld: oldTable.columns.filter((c) => !newByName.has(c.name) && !keyOldSet.has(c.id)).map((c) => c.name),
    onlyInNew: newTable.columns.filter((c) => !oldNames.has(c.name) && !keyNewSet.has(c.id)).map((c) => c.name),
    duplicateKeys: { old: oldIdx.duplicates, new: newIdx.duplicates },
  };
}

export const COMPARISON_STATUS = { added: 'Ajoutée', removed: 'Supprimée', modified: 'Modifiée' } as const;

/**
 * Le résultat sous forme de table (une ligne par cellule modifiée, une ligne par ligne ajoutée ou
 * supprimée) — pour l'exporter en CSV ou l'ouvrir dans un nouvel onglet.
 */
export function comparisonToTable(result: ComparisonResult, options: CompareOptions, name: string): Table {
  const oldKeyIds = options.keyPairs.map((p) => p.oldColumnId);
  const newKeyIds = options.keyPairs.map((p) => p.newColumnId);
  const rows: Record<string, string>[] = [];
  for (const r of result.removed) rows.push({ Statut: COMPARISON_STATUS.removed, Clé: displayKey(r, oldKeyIds), Colonne: '', 'Ancienne valeur': '', 'Nouvelle valeur': '' });
  for (const r of result.added) rows.push({ Statut: COMPARISON_STATUS.added, Clé: displayKey(r, newKeyIds), Colonne: '', 'Ancienne valeur': '', 'Nouvelle valeur': '' });
  for (const m of result.modified) {
    for (const c of m.changes) rows.push({ Statut: COMPARISON_STATUS.modified, Clé: m.key, Colonne: c.column, 'Ancienne valeur': c.oldValue, 'Nouvelle valeur': c.newValue });
  }
  return createTableFromRows(name, ['Statut', 'Clé', 'Colonne', 'Ancienne valeur', 'Nouvelle valeur'], rows);
}
