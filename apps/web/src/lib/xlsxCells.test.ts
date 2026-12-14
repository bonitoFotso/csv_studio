import { describe, expect, it } from 'vitest';
import { cellValueToString, excelDateToString, excelNumberToString, safeSheetName } from './xlsxCells.ts';

describe('cellValueToString', () => {
  it('garde le texte tel quel, y compris les zéros initiaux', () => {
    expect(cellValueToString('00237')).toBe('00237');
    expect(cellValueToString(null)).toBe('');
    expect(cellValueToString(undefined)).toBe('');
  });

  it('nombres : précision Excel, sans bruit binaire ni arrondi à 4 décimales', () => {
    expect(excelNumberToString(1250000)).toBe('1250000');
    expect(excelNumberToString(0.1 + 0.2)).toBe('0.3');
    expect(excelNumberToString(0.123456789)).toBe('0.123456789');
  });

  it('dates en JJ/MM/AAAA, heure seulement si présente', () => {
    expect(excelDateToString(new Date(Date.UTC(2026, 2, 5)))).toBe('05/03/2026');
    expect(excelDateToString(new Date(Date.UTC(2026, 2, 5, 14, 30)))).toBe('05/03/2026 14:30');
    expect(excelDateToString(new Date(Date.UTC(2026, 2, 5, 14, 30, 15)))).toBe('05/03/2026 14:30:15');
  });

  it('formules, texte enrichi, liens, erreurs, booléens', () => {
    expect(cellValueToString({ formula: 'A1+B1', result: 42 })).toBe('42');
    expect(cellValueToString({ sharedFormula: 'A1', result: 'ok' })).toBe('ok');
    expect(cellValueToString({ formula: 'X', result: undefined })).toBe('');
    expect(cellValueToString({ richText: [{ text: 'Dou' }, { text: 'ala' }] })).toBe('Douala');
    expect(cellValueToString({ text: 'site', hyperlink: 'https://exemple.cm' })).toBe('site');
    expect(cellValueToString({ error: '#N/A' })).toBe('#N/A');
    expect(cellValueToString(true)).toBe('VRAI');
  });
});

describe('safeSheetName', () => {
  it('retire les caractères interdits et coupe à 31', () => {
    expect(safeSheetName('ventes [2026]/T1')).toBe('ventes  2026  T1');
    expect(safeSheetName('x'.repeat(40))).toHaveLength(31);
    expect(safeSheetName('???')).toBe('Feuille1');
  });
});
