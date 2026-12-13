import { beforeAll, describe, expect, it } from 'vitest';
import { registerAllOperations } from './index.ts';
import { getOperationDefinition } from '../registry.ts';
import { createTableFromRows, getColumnId } from '../table.ts';
import type { DeleteRowsParams } from './deleteRows.ts';
import { createOperation } from '../pipeline.ts';
import { replay } from '../replay.ts';

beforeAll(() => registerAllOperations());

function table() {
  return createTableFromRows('candidats', ['nom', 'note'], [
    { nom: 'Fotso', note: '15' },
    { nom: 'Kamga', note: '8' },
    { nom: 'Ngo', note: '12' },
  ]);
}

describe('delete_rows', () => {
  it('supprime uniquement les lignes ciblées', () => {
    const t = table();
    const def = getOperationDefinition('delete_rows');
    const params: DeleteRowsParams = { rowIds: [t.rows[1].id] };
    const nomId = getColumnId(t, 'nom');
    const { table: out, report } = def.apply(t, params, {} as any);
    expect(out.rows.map((r) => r.cells[nomId])).toEqual(['Fotso', 'Ngo']);
    expect(report.rowsRemoved).toBe(1);
    expect(report.rowsIn).toBe(3);
    expect(report.rowsOut).toBe(2);
    expect(report.affectedRowIds).toEqual([t.rows[1].id]);
  });

  it('supprime plusieurs lignes en une étape', () => {
    const t = table();
    const def = getOperationDefinition('delete_rows');
    const params: DeleteRowsParams = { rowIds: [t.rows[0].id, t.rows[2].id] };
    const nomId = getColumnId(t, 'nom');
    const { table: out, report } = def.apply(t, params, {} as any);
    expect(out.rows.map((r) => r.cells[nomId])).toEqual(['Kamga']);
    expect(report.rowsRemoved).toBe(2);
  });

  it('une ligne absente de la table est ignorée silencieusement', () => {
    const t = table();
    const def = getOperationDefinition('delete_rows');
    const params: DeleteRowsParams = { rowIds: ['inconnu'] };
    const { table: out, report } = def.apply(t, params, {} as any);
    expect(out.rows.length).toBe(3);
    expect(report.rowsRemoved).toBe(0);
  });

  it('ne mute pas la table source', () => {
    const t = table();
    const def = getOperationDefinition('delete_rows');
    const originalLength = t.rows.length;
    def.apply(t, { rowIds: [t.rows[0].id] }, {} as any);
    expect(t.rows.length).toBe(originalLength);
  });

  it('toPortable sérialise par position de ligne, lisible dans le JSON exporté', () => {
    const t = table();
    const def = getOperationDefinition('delete_rows');
    const params: DeleteRowsParams = { rowIds: [t.rows[1].id, t.rows[2].id] };
    const portable = def.toPortable(params, t, {} as any);
    expect(portable.params).toEqual({ rowIndexes: [1, 2] });
    expect(portable.columnNames).toEqual([]);
  });

  it('rebind refuse explicitement de rejouer cette étape', () => {
    const def = getOperationDefinition('delete_rows');
    expect(() => def.rebind({ rowIndexes: [] }, {})).toThrow(/ne peut pas être rejouée/);
  });
  it('rejeu complet : une suppression posée après un « Résumer » retrouve toujours ses lignes', () => {
    const t = createTableFromRows('t', ['ville'], [{ ville: 'Douala' }, { ville: 'Yaoundé' }, { ville: 'Douala' }]);
    const villeId = getColumnId(t, 'ville');
    const summarizeStep = {
      operation: createOperation('summarize', {
        groupBy: [{ columnId: villeId, normalization: 'none' }],
        aggregates: [{ fn: 'count', asName: 'n' }],
      }),
    };
    // Premier rejeu : l'utilisateur voit la table résumée et sélectionne la ligne « Yaoundé ».
    const before = replay(t, [summarizeStep] as any, 1).table;
    const outVille = before.columns.find((c) => c.name === 'ville')!.id;
    const yaounde = before.rows.find((r) => r.cells[outVille] === 'Yaoundé')!;
    // Second rejeu, complet, avec l'étape de suppression ajoutée en fin de pipeline.
    const deleteStep = { operation: createOperation<DeleteRowsParams>('delete_rows', { rowIds: [yaounde.id] }) };
    const after = replay(t, [summarizeStep, deleteStep] as any, 2).table;
    const afterVille = after.columns.find((c) => c.name === 'ville')!.id;
    expect(after.rows.map((r) => r.cells[afterVille])).toEqual(['Douala']);
  });
});
