import { beforeAll, describe, expect, it } from 'vitest';
import { registerAllOperations } from './index.ts';
import { getOperationDefinition } from '../registry.ts';
import { createTableFromRows, getColumnId } from '../table.ts';
import { ctx, roundTrip } from './testHelpers.ts';
import type { FillEmptyParams } from './fillEmpty.ts';

beforeAll(() => registerAllOperations());

describe('fill_empty', () => {
  const table = createTableFromRows('t', ['region', 'ville', 'defaut'], [
    { region: '', ville: 'A', defaut: 'X' },
    { region: 'Littoral', ville: 'Douala', defaut: 'Y' },
    { region: '  ', ville: 'Edéa', defaut: 'Z' },
    { region: 'Centre', ville: '', defaut: 'W' },
    { region: '', ville: 'Mbalmayo', defaut: 'V' },
  ]);
  const region = getColumnId(table, 'region');

  it('previous : recopie la valeur du dessus, la tête vide reste vide', () => {
    const { table: out, report } = getOperationDefinition('fill_empty').apply(table, { columnIds: [region], mode: 'previous' } satisfies FillEmptyParams, ctx());
    expect(out.rows.map((r) => r.cells[region])).toEqual(['', 'Littoral', 'Littoral', 'Centre', 'Centre']);
    expect(report.rowsModified).toBe(2);
  });

  it('constant et column ne touchent que les vides', () => {
    const def = getOperationDefinition('fill_empty');
    const ville = getColumnId(table, 'ville');
    const constant = def.apply(table, { columnIds: [ville], mode: 'constant', value: 'Inconnue' }, ctx()).table;
    expect(constant.rows.map((r) => r.cells[ville])).toEqual(['A', 'Douala', 'Edéa', 'Inconnue', 'Mbalmayo']);
    const fromCol = def.apply(table, { columnIds: [region], mode: 'column', sourceColumnId: getColumnId(table, 'defaut') }, ctx()).table;
    expect(fromCol.rows.map((r) => r.cells[region])).toEqual(['X', 'Littoral', 'Z', 'Centre', 'V']);
  });

  it('round-trip', () => {
    const params: FillEmptyParams = { columnIds: [region], mode: 'column', sourceColumnId: getColumnId(table, 'defaut') };
    expect(roundTrip('fill_empty', params, table)).toEqual(params);
  });
});
