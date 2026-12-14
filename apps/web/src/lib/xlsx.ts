import { dedupeColumnNames } from '@csv-studio/core/csv.ts';
import type { Column, Table } from '@csv-studio/core/engine/types.ts';
import { cellValueToString, safeSheetName } from './xlsxCells.ts';

// Import / export Excel (.xlsx) via exceljs, chargé à la demande (`import()`) : ~1 Mo qui ne doit
// pas peser sur le chargement initial. Tout reste local : le fichier est lu et écrit dans le
// navigateur, aucune requête réseau.

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export interface ParsedSheet {
  name: string;
  columnNames: string[];
  rows: Record<string, string>[];
}

async function loadExcelJs() {
  const mod = await import('exceljs');
  // Selon l'environnement (bundle navigateur ou module Node des tests), l'API est sur `default`.
  return (mod as unknown as { default?: typeof mod }).default ?? mod;
}

/**
 * Lit toutes les feuilles non vides d'un classeur. Première ligne non vide = en-têtes ; les lignes
 * entièrement vides sont ignorées. Toutes les valeurs deviennent des chaînes (`cellValueToString`).
 */
export async function readXlsx(data: ArrayBuffer): Promise<ParsedSheet[]> {
  const ExcelJS = await loadExcelJs();
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(data);

  const sheets: ParsedSheet[] = [];
  workbook.eachSheet((sheet) => {
    const matrix: string[][] = [];
    sheet.eachRow({ includeEmpty: false }, (row) => {
      // `row.values` est indexé à partir de 1 (l'index 0 est toujours vide).
      const values = (row.values as unknown[]).slice(1).map(cellValueToString);
      if (values.some((v) => v.trim() !== '')) matrix.push(values);
    });
    if (matrix.length === 0) return;
    const width = Math.max(...matrix.map((r) => r.length));
    const header = Array.from({ length: width }, (_, i) => matrix[0][i] ?? '');
    const columnNames = dedupeColumnNames(header);
    const rows = matrix.slice(1).map((r) => Object.fromEntries(columnNames.map((name, i) => [name, r[i] ?? ''])));
    sheets.push({ name: sheet.name, columnNames, rows });
  });
  return sheets;
}

/**
 * Écrit une table dans un classeur d'une feuille. Les cellules sont écrites **en texte** : aucune
 * conversion en nombre ou en date, pour qu'un « 00237 » ou un « 05/03/2026 » reste exactement ce
 * qu'il est dans l'app (même invariant que l'export CSV).
 */
export async function writeXlsx(table: Table, columns: Pick<Column, 'id' | 'name'>[]): Promise<ArrayBuffer> {
  const ExcelJS = await loadExcelJs();
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'CSV Studio';
  const sheet = workbook.addWorksheet(safeSheetName(table.name), { views: [{ state: 'frozen', ySplit: 1 }] });

  sheet.columns = columns.map((c) => {
    let longest = c.name.length;
    for (let i = 0; i < Math.min(table.rows.length, 200); i++) longest = Math.max(longest, (table.rows[i].cells[c.id] ?? '').length);
    return { header: c.name, key: c.id, width: Math.min(60, Math.max(8, longest + 2)), style: { numFmt: '@' } };
  });
  sheet.getRow(1).font = { bold: true };
  for (const r of table.rows) sheet.addRow(columns.map((c) => r.cells[c.id] ?? ''));

  return (await workbook.xlsx.writeBuffer()) as ArrayBuffer;
}
