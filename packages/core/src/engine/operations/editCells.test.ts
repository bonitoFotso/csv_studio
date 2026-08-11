import { beforeAll, describe, expect, it } from 'vitest';
import { registerAllOperations } from './index.ts';
import { getOperationDefinition } from '../registry.ts';
import { createTableFromRows, getColumnId } from '../table.ts';
import type { EditCellsParams } from './editCells.ts';

beforeAll(() => registerAllOperations());

function table() {
  return createTableFromRows('candidats', ['nom', 'note'], [
    { nom: 'Fotso', note: '15' },
    { nom: 'Kamga', note: '8' },
    { nom: 'Ngo', note: '12' },
  ]);
}

describe('edit_cells', () => {
  it('modifie la cellule ciblée sans toucher aux autres', () => {
    const t = table();
    const def = getOperationDefinition('edit_cells');
    const nomId = getColumnId(t, 'nom');
    const rowId = t.rows[1].id;
    const params: EditCellsParams = { edits: [{ rowId, columnId: nomId, value: 'Kamga (corrigé)' }] };
    const { table: out, report } = def.apply(t, params, {} as any);
    expect(out.rows.map((r) => r.cells[nomId])).toEqual(['Fotso', 'Kamga (corrigé)', 'Ngo']);
    expect(report.rowsModified).toBe(1);
  });

  it('plusieurs édits sur la même ligne comptent pour une seule ligne modifiée', () => {
    const t = table();
    const def = getOperationDefinition('edit_cells');
    const nomId = getColumnId(t, 'nom');
    const noteId = getColumnId(t, 'note');
    const rowId = t.rows[0].id;
    const params: EditCellsParams = {
      edits: [
        { rowId, columnId: nomId, value: 'Fotso B.' },
        { rowId, columnId: noteId, value: '16' },
      ],
    };
    const { table: out, report } = def.apply(t, params, {} as any);
    expect(out.rows[0].cells[nomId]).toBe('Fotso B.');
    expect(out.rows[0].cells[noteId]).toBe('16');
    expect(report.rowsModified).toBe(1);
  });

  it("réécrire la même valeur n'est pas compté comme une modification", () => {
    const t = table();
    const def = getOperationDefinition('edit_cells');
    const nomId = getColumnId(t, 'nom');
    const rowId = t.rows[0].id;
    const params: EditCellsParams = { edits: [{ rowId, columnId: nomId, value: 'Fotso' }] };
    const { report } = def.apply(t, params, {} as any);
    expect(report.rowsModified).toBe(0);
  });

  it('une ligne absente de la table (déjà supprimée en amont) est ignorée silencieusement', () => {
    const t = table();
    const def = getOperationDefinition('edit_cells');
    const nomId = getColumnId(t, 'nom');
    const params: EditCellsParams = { edits: [{ rowId: 'inconnu', columnId: nomId, value: 'X' }] };
    const { table: out, report } = def.apply(t, params, {} as any);
    expect(out.rows.map((r) => r.cells[nomId])).toEqual(['Fotso', 'Kamga', 'Ngo']);
    expect(report.rowsModified).toBe(0);
  });

  it('une colonne inconnue fait échouer explicitement', () => {
    const t = table();
    const def = getOperationDefinition('edit_cells');
    const params: EditCellsParams = { edits: [{ rowId: t.rows[0].id, columnId: 'inconnue', value: 'X' }] };
    expect(() => def.apply(t, params, {} as any)).toThrow('Colonne introuvable');
  });

  it('ne mute pas la table source', () => {
    const t = table();
    const def = getOperationDefinition('edit_cells');
    const nomId = getColumnId(t, 'nom');
    const original = t.rows.map((r) => r.cells[nomId]);
    def.apply(t, { edits: [{ rowId: t.rows[0].id, columnId: nomId, value: 'X' }] }, {} as any);
    expect(t.rows.map((r) => r.cells[nomId])).toEqual(original);
  });

  it('toPortable sérialise par position de ligne + nom de colonne, lisible dans le JSON exporté', () => {
    const t = table();
    const def = getOperationDefinition('edit_cells');
    const nomId = getColumnId(t, 'nom');
    const params: EditCellsParams = { edits: [{ rowId: t.rows[1].id, columnId: nomId, value: 'Kamga (corrigé)' }] };
    const portable = def.toPortable(params, t, {} as any);
    expect(portable.params).toEqual({ edits: [{ rowIndex: 1, columnName: 'nom', value: 'Kamga (corrigé)' }] });
    expect(portable.columnNames).toEqual(['nom']);
  });

  it('rebind refuse explicitement de rejouer cette étape', () => {
    const def = getOperationDefinition('edit_cells');
    expect(() => def.rebind({ edits: [] }, {})).toThrow(/ne peut pas être rejouée/);
  });
});
