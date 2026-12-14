import { beforeAll, describe, expect, it } from 'vitest';
import { registerAllOperations } from './index.ts';
import { getOperationDefinition } from '../registry.ts';
import { createTableFromRows, getColumnId } from '../table.ts';
import { ctx, cell, roundTrip } from './testHelpers.ts';
import type { SplitColumnParams } from './splitColumn.ts';

beforeAll(() => registerAllOperations());

describe('split_column', () => {
  const table = createTableFromRows('t', ['lieu', 'x'], [
    { lieu: 'Douala, Littoral, Cameroun', x: '1' },
    { lieu: 'Yaoundé', x: '2' },
    { lieu: '', x: '3' },
  ]);
  const base: Omit<SplitColumnParams, 'columnId'> = { mode: 'separator', separator: ',', names: ['Ville', 'Reste'], keepOriginal: true, trim: true };

  it('coupe sur le séparateur, la dernière colonne garde le reste, insérées après la colonne', () => {
    const { table: out } = getOperationDefinition('split_column').apply(table, { ...base, columnId: getColumnId(table, 'lieu') }, ctx());
    expect(out.columns.map((c) => c.name)).toEqual(['lieu', 'Ville', 'Reste', 'x']);
    expect(cell(out, 0, 'Ville')).toBe('Douala');
    expect(cell(out, 0, 'Reste')).toBe('Littoral, Cameroun');
    expect(cell(out, 1, 'Ville')).toBe('Yaoundé');
    expect(cell(out, 1, 'Reste')).toBe('');
  });

  it('supprime la colonne d\'origine si demandé, sans muter la source', () => {
    const { table: out } = getOperationDefinition('split_column').apply(table, { ...base, keepOriginal: false, columnId: getColumnId(table, 'lieu') }, ctx());
    expect(out.columns.map((c) => c.name)).toEqual(['Ville', 'Reste', 'x']);
    expect(getColumnId(table, 'lieu') in out.rows[0].cells).toBe(false);
    expect(table.rows[0].cells[getColumnId(table, 'lieu')]).toBe('Douala, Littoral, Cameroun');
  });

  it('mode motif : un groupe par colonne, les non-correspondances comptées', () => {
    const t = createTableFromRows('t', ['tel'], [{ tel: '+237 699112233' }, { tel: 'inconnu' }]);
    const { table: out, report } = getOperationDefinition('split_column').apply(
      t,
      { columnId: getColumnId(t, 'tel'), mode: 'pattern', pattern: '\\+(\\d+) (\\d+)', names: ['Indicatif', 'Numéro'], keepOriginal: true, trim: true },
      ctx(),
    );
    expect(cell(out, 0, 'Indicatif')).toBe('237');
    expect(cell(out, 0, 'Numéro')).toBe('699112233');
    expect(cell(out, 1, 'Indicatif')).toBe('');
    expect(report.notes).toEqual([expect.stringMatching(/^1 valeur/)]);
    expect(report.unmatched).toBeUndefined();
  });

  it('refuse un motif invalide avec un message lisible', () => {
    expect(() =>
      getOperationDefinition('split_column').apply(table, { ...base, mode: 'pattern', pattern: '(', columnId: getColumnId(table, 'lieu') }, ctx()),
    ).toThrow(/Motif invalide/);
  });

  it('round-trip toPortable / rebind', () => {
    const params = { ...base, columnId: getColumnId(table, 'lieu') };
    expect(roundTrip('split_column', params, table)).toEqual(params);
  });
});
