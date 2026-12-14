import { beforeAll, describe, expect, it } from 'vitest';
import { registerAllOperations } from './index.ts';
import { getOperationDefinition } from '../registry.ts';
import { createTableFromRows, getColumnId } from '../table.ts';
import { ctx, roundTrip } from './testHelpers.ts';
import { replay } from '../replay.ts';
import { addStep, createOperation, createPipeline } from '../pipeline.ts';
import type { ValidateRowsParams } from './validateRows.ts';

beforeAll(() => registerAllOperations());

describe('validate_rows', () => {
  const table = createTableFromRows('t', ['nom', 'tel', 'montant', 'statut', 'naissance'], [
    { nom: 'Fotso', tel: '699112233', montant: '15000', statut: 'actif', naissance: '15/03/1998' },
    { nom: '', tel: '6991', montant: '12,5', statut: 'actif', naissance: 'hier' },
    { nom: 'Kamga', tel: '', montant: '-3', statut: 'radié', naissance: '' },
    { nom: 'Fotso', tel: '699112233', montant: '', statut: 'inactif', naissance: '02/11/2000' },
  ]);
  const id = (n: string) => getColumnId(table, n);
  const params: ValidateRowsParams = {
    columnName: 'Contrôle',
    rules: [
      { kind: 'required', columnId: id('nom') },
      { kind: 'length', columnId: id('tel'), min: 9, max: 9 },
      { kind: 'integer', columnId: id('montant'), min: 0 },
      { kind: 'one_of', columnId: id('statut'), values: ['actif', 'inactif'] },
      { kind: 'date', columnId: id('naissance') },
      { kind: 'unique', columnId: id('tel'), message: 'téléphone déjà utilisé' },
    ],
  };

  it('liste les fautes par ligne, ignore les vides sauf pour obligatoire', () => {
    const { table: out, report } = getOperationDefinition('validate_rows').apply(table, params, ctx());
    const ctl = out.columns.find((c) => c.name === 'Contrôle')!.id;
    expect(out.rows[0].cells[ctl]).toBe('tel : téléphone déjà utilisé');
    expect(out.rows[1].cells[ctl]).toBe('nom : obligatoire ; tel : 9 caractères attendus ; montant : entier au moins 0 attendu ; naissance : date attendue (JJ/MM/AAAA ou AAAA-MM-JJ)');
    expect(out.rows[2].cells[ctl]).toBe('montant : entier au moins 0 attendu ; statut : valeur hors liste (actif, inactif)');
    expect(report.affectedRowIds).toEqual(table.rows.map((r) => r.id));
    expect(report.notes[0]).toBe('4 ligne(s) en faute sur 4.');
    expect(report.unmatched).toBeUndefined();
  });

  it('round-trip', () => {
    expect(roundTrip('validate_rows', params, table)).toEqual(params);
  });

  it('une colonne créée au rejeu garde son id, modifiable par edit_cells', () => {
    let pipeline = createPipeline(table.id);
    pipeline = addStep(pipeline, createOperation('validate_rows', params));
    const first = replay(table, pipeline.steps, pipeline.steps.length).table;
    const ctl = first.columns.find((c) => c.name === 'Contrôle')!.id;
    pipeline = addStep(pipeline, createOperation('edit_cells', { edits: [{ rowId: first.rows[0].id, columnId: ctl, value: 'vu' }] }));
    const second = replay(table, pipeline.steps, pipeline.steps.length).table;
    expect(second.rows[0].cells[ctl]).toBe('vu');
  });
});
