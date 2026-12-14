import { beforeAll, describe, expect, it } from 'vitest';
import { registerAllOperations } from './index.ts';
import { getOperationDefinition } from '../registry.ts';
import { createTableFromRows, getColumnId } from '../table.ts';
import { ctx, cell, roundTrip } from './testHelpers.ts';
import type { PivotParams } from './pivot.ts';

beforeAll(() => registerAllOperations());

describe('pivot', () => {
  const table = createTableFromRows('ventes', ['agence', 'mois', 'montant'], [
    { agence: 'Douala', mois: 'janv', montant: '100' },
    { agence: 'Douala', mois: 'févr', montant: '50' },
    { agence: 'Douala', mois: 'janv', montant: '25' },
    { agence: 'Yaoundé', mois: 'févr', montant: '10' },
  ]);
  const params = (): PivotParams => ({
    rowKeyColumnIds: [getColumnId(table, 'agence')],
    pivotColumnId: getColumnId(table, 'mois'),
    valueColumnId: getColumnId(table, 'montant'),
    fn: 'sum',
  });

  it('une ligne par clé, une colonne par valeur, intersection vide sans donnée', () => {
    const { table: out } = getOperationDefinition('pivot').apply(table, params(), ctx());
    expect(out.columns.map((c) => c.name)).toEqual(['agence', 'févr', 'janv']);
    expect(out.rows).toHaveLength(2);
    expect(cell(out, 0, 'janv')).toBe('125');
    expect(cell(out, 0, 'févr')).toBe('50');
    expect(cell(out, 1, 'janv')).toBe('');
    expect(cell(out, 1, 'févr')).toBe('10');
  });

  it('identifiants de colonnes liés à la valeur, stables quand la donnée change', () => {
    const def = getOperationDefinition('pivot');
    const a = def.apply(table, params(), ctx('etape')).table;
    const fewer = { ...table, rows: table.rows.filter((r) => r.cells[getColumnId(table, 'mois')] === 'janv') };
    const b = def.apply(fewer, params(), ctx('etape')).table;
    expect(b.columns.find((c) => c.name === 'janv')!.id).toBe(a.columns.find((c) => c.name === 'janv')!.id);
    expect(b.rows[0].id).toBe(a.rows[0].id);
  });

  it('refuse au-delà de 500 colonnes', () => {
    const big = createTableFromRows('t', ['k', 'p'], Array.from({ length: 501 }, (_, i) => ({ k: 'a', p: String(i) })));
    expect(() =>
      getOperationDefinition('pivot').apply(big, { rowKeyColumnIds: [getColumnId(big, 'k')], pivotColumnId: getColumnId(big, 'p'), fn: 'count' }, ctx()),
    ).toThrow(/au plus 500/);
  });

  it('round-trip', () => {
    expect(roundTrip('pivot', params(), table)).toEqual(params());
  });
});
