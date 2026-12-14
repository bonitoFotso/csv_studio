import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { createTableFromRows } from '@csv-studio/core/engine/table.ts';
import { readXlsx, writeXlsx } from './xlsx.ts';

describe('xlsx', () => {
  it('aller-retour : les valeurs restent des chaînes identiques (zéros initiaux, dates, virgules)', async () => {
    const table = createTableFromRows('Candidats [2026]', ['matricule', 'nom', 'montant', 'date'], [
      { matricule: '00237', nom: 'Fotso', montant: '1 250 000', date: '05/03/2026' },
      { matricule: '00238', nom: 'Ngo, Bassa', montant: '12,5', date: '' },
    ]);
    const buffer = await writeXlsx(table, table.columns);
    const sheets = await readXlsx(buffer);
    expect(sheets).toHaveLength(1);
    expect(sheets[0].name).toBe('Candidats  2026');
    expect(sheets[0].columnNames).toEqual(['matricule', 'nom', 'montant', 'date']);
    expect(sheets[0].rows).toEqual([
      { matricule: '00237', nom: 'Fotso', montant: '1 250 000', date: '05/03/2026' },
      { matricule: '00238', nom: 'Ngo, Bassa', montant: '12,5', date: '' },
    ]);
  }, 20000);

  it('lit un classeur saisi dans Excel : nombres, dates, formules, en-têtes vides ou en double, feuilles vides ignorées', async () => {
    const wb = new ExcelJS.Workbook();
    const s = wb.addWorksheet('Ventes');
    s.addRow(['Agence', 'Montant', '', 'Montant', 'Date']);
    s.addRow(['Douala', 150000, 'x', 0.1 + 0.2, new Date(Date.UTC(2026, 0, 15))]);
    s.addRow([]);
    s.addRow(['Yaoundé', { formula: 'B2*2', result: 300000 }, '', 3, new Date(Date.UTC(2026, 0, 16, 9, 5))]);
    wb.addWorksheet('Vide');
    const buffer = (await wb.xlsx.writeBuffer()) as ArrayBuffer;

    const sheets = await readXlsx(buffer);
    expect(sheets.map((x) => x.name)).toEqual(['Ventes']);
    expect(sheets[0].columnNames).toEqual(['Agence', 'Montant', 'Colonne 3', 'Montant (2)', 'Date']);
    expect(sheets[0].rows).toEqual([
      { Agence: 'Douala', Montant: '150000', 'Colonne 3': 'x', 'Montant (2)': '0.3', Date: '15/01/2026' },
      { Agence: 'Yaoundé', Montant: '300000', 'Colonne 3': '', 'Montant (2)': '3', Date: '16/01/2026 09:05' },
    ]);
  }, 20000);
});
