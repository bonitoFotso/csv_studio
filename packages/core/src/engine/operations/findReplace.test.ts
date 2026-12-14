import { beforeAll, describe, expect, it } from 'vitest';
import { registerAllOperations } from './index.ts';
import { getOperationDefinition } from '../registry.ts';
import { createTableFromRows, getColumnId } from '../table.ts';
import { ctx, cell, roundTrip } from './testHelpers.ts';
import { countFindReplace, type FindReplaceParams } from './findReplace.ts';

beforeAll(() => registerAllOperations());

describe('find_replace', () => {
  const table = createTableFromRows('t', ['ville', 'note'], [
    { ville: 'DOUALA', note: 'Douala centre' },
    { ville: 'douala', note: '5$' },
    { ville: 'Yaoundé', note: 'rien' },
  ]);
  const ville = getColumnId(table, 'ville');

  it('contains, insensible à la casse, sur toutes les colonnes', () => {
    const params: FindReplaceParams = { columnIds: [], find: 'douala', replace: 'Dla', mode: 'contains', caseSensitive: false };
    const { table: out, report } = getOperationDefinition('find_replace').apply(table, params, ctx());
    expect(cell(out, 0, 'ville')).toBe('Dla');
    expect(cell(out, 0, 'note')).toBe('Dla centre');
    expect(report.rowsModified).toBe(2);
    expect(countFindReplace(table, params)).toEqual({ cells: 3, rows: 2 });
  });

  it('whole ne remplace que la cellule entière ; le $ du remplacement texte reste littéral', () => {
    const def = getOperationDefinition('find_replace');
    const whole = def.apply(table, { columnIds: [ville], find: 'douala', replace: 'Douala', mode: 'whole', caseSensitive: true }, ctx()).table;
    expect(whole.rows.map((r) => r.cells[ville])).toEqual(['DOUALA', 'Douala', 'Yaoundé']);
    const dollar = def.apply(table, { columnIds: [], find: 'rien', replace: '$1 €', mode: 'contains', caseSensitive: true }, ctx()).table;
    expect(cell(dollar, 2, 'note')).toBe('$1 €');
  });

  it('regex avec groupes', () => {
    const t = createTableFromRows('t', ['d'], [{ d: '2026-03-05' }]);
    const out = getOperationDefinition('find_replace').apply(
      t,
      { columnIds: [], find: '(\\d{4})-(\\d{2})-(\\d{2})', replace: '$3/$2/$1', mode: 'regex', caseSensitive: true },
      ctx(),
    ).table;
    expect(cell(out, 0, 'd')).toBe('05/03/2026');
  });

  it('round-trip', () => {
    const params: FindReplaceParams = { columnIds: [ville], find: 'a', replace: 'b', mode: 'contains', caseSensitive: false };
    expect(roundTrip('find_replace', params, table)).toEqual(params);
  });
});
