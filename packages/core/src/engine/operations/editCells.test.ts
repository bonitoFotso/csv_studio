import { createOperation } from '../pipeline.ts';
import { replay } from '../replay.ts';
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
  describe('colonne créée par une étape précédente (rejeu complet)', () => {
    // Bug signalé : impossible de modifier une cellule d'une colonne ajoutée. La colonne recevait
    // un UUID aléatoire à chaque rejeu ; l'édition, enregistrée avec l'id vu à l'écran, ne
    // retrouvait plus sa colonne au rejeu suivant (« Colonne introuvable »).
    const cases: [string, string, unknown][] = [
      ['add_constant_column', 'statut', { name: 'statut', value: 'à traiter' }],
      ['duplicate_column', 'nom (copie)', null],
      ['summarize', 'n', null],
    ];

    for (const [type, newColumnName, fixedParams] of cases) {
      it(`${type} : la modification d'une cellule de la nouvelle colonne survit au rejeu`, () => {
        const t = createTableFromRows('candidats', ['nom'], [{ nom: 'Fotso' }, { nom: 'Kamga' }]);
        const nomId = getColumnId(t, 'nom');
        const params =
          type === 'duplicate_column'
            ? { columnId: nomId, newName: 'nom (copie)' }
            : type === 'summarize'
              ? { groupBy: [{ columnId: nomId, normalization: 'none' }], aggregates: [{ fn: 'count', asName: 'n' }] }
              : fixedParams;
        const addStep = { operation: createOperation(type as any, params) };

        // L'utilisateur voit la table après l'ajout et double-clique une cellule de la nouvelle colonne.
        const shown = replay(t, [addStep] as any, 1).table;
        const newCol = shown.columns.find((c) => c.name === newColumnName);
        expect(newCol, `colonne ${newColumnName} attendue`).toBeDefined();
        const targetRow = shown.rows[0];

        const editStep = { operation: createOperation('edit_cells', { edits: [{ rowId: targetRow.id, columnId: newCol!.id, value: 'MODIFIÉ' }] }) };
        const after = replay(t, [addStep, editStep] as any, 2).table;
        expect(after.rows[0].cells[newCol!.id]).toBe('MODIFIÉ');
      });
    }
  });
});
