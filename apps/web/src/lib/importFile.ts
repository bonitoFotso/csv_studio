import { createTableFromRows } from '@csv-studio/core/engine/table.ts';
import type { Table } from '@csv-studio/core/engine/types.ts';
import { parseCsvFile } from '@/lib/csv.ts';

/** Extensions acceptées par tous les points d'import de l'app. */
export const IMPORT_ACCEPT = '.csv,text/csv,.txt,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export function isImportableFile(name: string): boolean {
  return /\.(csv|txt|xlsx)$/i.test(name);
}

export function baseName(filename: string): string {
  return filename.replace(/\.[^.]+$/, '');
}

/**
 * Une ou plusieurs tables depuis un fichier : un CSV donne une table, un classeur Excel une table
 * par feuille non vide (nommée « fichier — feuille » s'il y en a plusieurs). Le lecteur Excel est
 * chargé à la demande.
 */
export async function fileToTables(file: File): Promise<Table[]> {
  const name = baseName(file.name);
  if (/\.xlsx$/i.test(file.name)) {
    const { readXlsx } = await import('@/lib/xlsx.ts');
    const sheets = await readXlsx(await file.arrayBuffer());
    if (sheets.length === 0) throw new Error(`« ${file.name} » ne contient aucune feuille avec des données.`);
    return sheets.map((s) => createTableFromRows(sheets.length > 1 ? `${name} — ${s.name}` : name, s.columnNames, s.rows));
  }
  const parsed = await parseCsvFile(file);
  return [createTableFromRows(name, parsed.columnNames, parsed.rows)];
}
