import { beforeAll, describe, expect, it } from 'vitest';
import { registerAllOperations } from './index.ts';
import { getOperationDefinition } from '../registry.ts';
import { createTableFromRows, getColumnId } from '../table.ts';
import { ctx, cell, roundTrip } from './testHelpers.ts';
import type { UnpivotParams } from './unpivot.ts';

beforeAll(() => registerAllOperations());

describe('unpivot', () => {
  const table = createTableFromRows('t', ['agence', 'janv', 'févr'], [
    { agence: 'Douala', janv: '125', févr: '50' },
    { agence: 'Yaoundé', janv: '', févr: '10' },
  ]);
  const params = (dropEmpty: boolean): UnpivotParams => ({
    columnIds: [getColumnId(table, 'janv'), getColumnId(table, 'févr')],
    keyName: 'Mois',
    valueName: 'Montant',
    dropEmpty,
  });

  it('transforme les colonnes en lignes avec des ids déterministes', () => {
    const { table: out } = getOperationDefinition('unpivot').apply(table, params(true), ctx());
    expect(out.columns.map((c) => c.name)).toEqual(['agence', 'Mois', 'Montant']);
    expect(out.rows.map((r) => [cell({ ...out, rows: [r] }, 0, 'agence'), cell({ ...out, rows: [r] }, 0, 'Mois'), cell({ ...out, rows: [r] }, 0, 'Montant')])).toEqual([
      ['Douala', 'janv', '125'],
      ['Douala', 'févr', '50'],
      ['Yaoundé', 'févr', '10'],
    ]);
    expect(out.rows[0].id).toBe(`${table.rows[0].id}:${getColumnId(table, 'janv')}`);
  });

  it('garde les cellules vides si demandé', () => {
    expect(getOperationDefinition('unpivot').apply(table, params(false), ctx()).table.rows).toHaveLength(4);
  });

  it('round-trip', () => {
    expect(roundTrip('unpivot', params(true), table)).toEqual(params(true));
  });
});
