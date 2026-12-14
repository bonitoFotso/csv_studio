import { beforeAll, describe, expect, it } from 'vitest';
import { registerAllOperations } from './index.ts';
import { getOperationDefinition } from '../registry.ts';
import { createTableFromRows, getColumnId } from '../table.ts';
import { ctx, roundTrip } from './testHelpers.ts';
import { formatDateParts, parseDatePartsWithOrder } from '../dateParse.ts';
import type { FormatDatesParams } from './formatDates.ts';

beforeAll(() => registerAllOperations());

describe('format_dates', () => {
  it('formatDateParts gère tous les jetons', () => {
    const p = { year: 2026, month: 3, day: 5 };
    expect(formatDateParts(p, 'DD/MM/YYYY')).toBe('05/03/2026');
    expect(formatDateParts(p, 'YYYY-MM-DD')).toBe('2026-03-05');
    expect(formatDateParts(p, 'D MMMM YYYY')).toBe('5 mars 2026');
    expect(formatDateParts({ year: 2026, month: 1, day: 15 }, 'D MMM YY')).toBe('15 janv. 26');
  });

  it('parseDatePartsWithOrder lit MM/JJ/AAAA seulement si demandé', () => {
    expect(parseDatePartsWithOrder('03/05/2026', 'dmy')).toEqual({ year: 2026, month: 5, day: 3 });
    expect(parseDatePartsWithOrder('03/05/2026', 'mdy')).toEqual({ year: 2026, month: 3, day: 5 });
    expect(parseDatePartsWithOrder('13/05/2026', 'mdy')).toBeNull();
    expect(parseDatePartsWithOrder('2026-03-05', 'mdy')).toEqual({ year: 2026, month: 3, day: 5 });
  });

  it('convertit, laisse intactes les valeurs non reconnues et les compte', () => {
    const table = createTableFromRows('t', ['d'], [{ d: '05/03/2026' }, { d: 'demain' }, { d: '' }, { d: '2026-12-01' }]);
    const params: FormatDatesParams = { columnIds: [getColumnId(table, 'd')], pattern: 'YYYY-MM-DD', sourceOrder: 'dmy' };
    const { table: out, report } = getOperationDefinition('format_dates').apply(table, params, ctx());
    expect(out.rows.map((r) => r.cells[params.columnIds[0]])).toEqual(['2026-03-05', 'demain', '', '2026-12-01']);
    expect(report.rowsModified).toBe(1);
    expect(report.notes).toEqual([expect.stringMatching(/^1 valeur/)]);
    expect(report.unmatched).toBeUndefined();
    expect(roundTrip('format_dates', params, table)).toEqual(params);
  });
});
