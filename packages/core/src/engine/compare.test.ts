import { describe, expect, it } from 'vitest';
import { compareTables, comparisonToTable, type CompareOptions } from './compare.ts';
import { createTableFromRows, getColumnId } from './table.ts';

const oldT = createTableFromRows('v1', ['matricule', 'nom', 'ville', 'retiree'], [
  { matricule: 'A1', nom: 'Fotso', ville: 'Douala', retiree: 'x' },
  { matricule: 'A2', nom: 'Kamga', ville: 'Yaoundé', retiree: 'x' },
  { matricule: 'A3', nom: 'Ngo', ville: 'Bafoussam', retiree: 'x' },
]);
const newT = createTableFromRows('v2', ['Matricule', 'nom', 'ville', 'ajoutee'], [
  { Matricule: 'A1', nom: 'Fotso', ville: 'DOUALA', ajoutee: 'y' },
  { Matricule: 'A3', nom: 'Ngo Bassa', ville: 'Bafoussam', ajoutee: 'y' },
  { Matricule: 'A4', nom: 'Eto', ville: 'Kribi', ajoutee: 'y' },
]);
const opts = (normalization: CompareOptions['normalization']): CompareOptions => ({
  keyPairs: [{ oldColumnId: getColumnId(oldT, 'matricule'), newColumnId: getColumnId(newT, 'Matricule') }],
  normalization,
});

describe('compareTables', () => {
  it('trouve lignes ajoutées, supprimées et cellules modifiées', () => {
    const r = compareTables(oldT, newT, opts('none'));
    expect(r.added.map((x) => x.cells[getColumnId(newT, 'Matricule')])).toEqual(['A4']);
    expect(r.removed.map((x) => x.cells[getColumnId(oldT, 'matricule')])).toEqual(['A2']);
    expect(r.modified.map((m) => [m.key, m.changes])).toEqual([
      ['A1', [{ column: 'ville', oldValue: 'Douala', newValue: 'DOUALA' }]],
      ['A3', [{ column: 'nom', oldValue: 'Ngo', newValue: 'Ngo Bassa' }]],
    ]);
    expect(r.unchanged).toBe(0);
    expect(r.comparedColumns).toEqual(['nom', 'ville']);
    expect(r.onlyInOld).toEqual(['retiree']);
    expect(r.onlyInNew).toEqual(['ajoutee']);
  });

  it('normalisation texte : la casse ne compte plus comme une modification', () => {
    const r = compareTables(oldT, newT, opts('text'));
    expect(r.modified.map((m) => m.key)).toEqual(['A3']);
    expect(r.unchanged).toBe(1);
  });

  it('clés en double : appariées dans l\'ordre et signalées', () => {
    const a = createTableFromRows('a', ['k', 'v'], [
      { k: '1', v: 'a' },
      { k: '1', v: 'b' },
    ]);
    const b = createTableFromRows('b', ['k', 'v'], [{ k: '1', v: 'a' }]);
    const r = compareTables(a, b, { keyPairs: [{ oldColumnId: getColumnId(a, 'k'), newColumnId: getColumnId(b, 'k') }], normalization: 'none' });
    expect(r.unchanged).toBe(1);
    expect(r.removed).toHaveLength(1);
    expect(r.duplicateKeys).toEqual({ old: 1, new: 0 });
  });

  it('ne modifie aucune des deux tables, et se met en table exportable', () => {
    const before = JSON.stringify([oldT, newT]);
    const r = compareTables(oldT, newT, opts('none'));
    expect(JSON.stringify([oldT, newT])).toBe(before);
    const t = comparisonToTable(r, opts('none'), 'diff');
    expect(t.columns.map((c) => c.name)).toEqual(['Statut', 'Clé', 'Colonne', 'Ancienne valeur', 'Nouvelle valeur']);
    expect(t.rows.map((x) => x.cells[getColumnId(t, 'Statut')])).toEqual(['Supprimée', 'Ajoutée', 'Modifiée', 'Modifiée']);
  });

  it('refuse sans clé', () => {
    expect(() => compareTables(oldT, newT, { keyPairs: [], normalization: 'none' })).toThrow(/clé/);
  });
});
