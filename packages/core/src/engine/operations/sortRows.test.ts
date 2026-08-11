import { beforeAll, describe, expect, it } from 'vitest';
import { registerAllOperations } from './index.ts';
import { getOperationDefinition } from '../registry.ts';
import { createTableFromRows, getColumnId } from '../table.ts';
import type { SortRowsParams } from './sortRows.ts';

beforeAll(() => registerAllOperations());

function table() {
  return createTableFromRows(
    'candidats',
    ['nom', 'note', 'inscription'],
    [
      { nom: 'Ngo', note: '12', inscription: '2024-03-01' },
      { nom: 'fotso', note: '8,5', inscription: '15/01/2024' },
      { nom: 'Kamga', note: '', inscription: '' },
      { nom: 'Ateba', note: '20', inscription: '2023-11-20' },
    ],
  );
}

describe('sort_rows', () => {
  it('tri alphabétique (auto détecte texte) insensible à la casse, croissant', () => {
    const t = table();
    const def = getOperationDefinition('sort_rows');
    const params: SortRowsParams = { columnId: getColumnId(t, 'nom'), direction: 'asc', valueType: 'auto' };
    const { table: out } = def.apply(t, params, {} as any);
    expect(out.rows.map((r) => r.cells[getColumnId(t, 'nom')])).toEqual(['Ateba', 'fotso', 'Kamga', 'Ngo']);
  });

  it('tri alphabétique décroissant', () => {
    const t = table();
    const def = getOperationDefinition('sort_rows');
    const params: SortRowsParams = { columnId: getColumnId(t, 'nom'), direction: 'desc', valueType: 'text' };
    const { table: out } = def.apply(t, params, {} as any);
    expect(out.rows.map((r) => r.cells[getColumnId(t, 'nom')])).toEqual(['Ngo', 'Kamga', 'fotso', 'Ateba']);
  });

  it('tri numérique (auto détecte decimal, virgule française acceptée), les vides toujours en fin', () => {
    const t = table();
    const def = getOperationDefinition('sort_rows');
    const params: SortRowsParams = { columnId: getColumnId(t, 'note'), direction: 'asc', valueType: 'auto' };
    const { table: out } = def.apply(t, params, {} as any);
    expect(out.rows.map((r) => r.cells[getColumnId(t, 'note')])).toEqual(['8,5', '12', '20', '']);
  });

  it('tri numérique décroissant : les vides restent en fin (pas en tête)', () => {
    const t = table();
    const def = getOperationDefinition('sort_rows');
    const params: SortRowsParams = { columnId: getColumnId(t, 'note'), direction: 'desc', valueType: 'numeric' };
    const { table: out } = def.apply(t, params, {} as any);
    expect(out.rows.map((r) => r.cells[getColumnId(t, 'note')])).toEqual(['20', '12', '8,5', '']);
  });

  it('tri date (auto détecte date, formats ISO et jj/mm/aaaa mélangés)', () => {
    const t = table();
    const def = getOperationDefinition('sort_rows');
    const params: SortRowsParams = { columnId: getColumnId(t, 'inscription'), direction: 'asc', valueType: 'auto' };
    const { table: out } = def.apply(t, params, {} as any);
    expect(out.rows.map((r) => r.cells[getColumnId(t, 'inscription')])).toEqual(['2023-11-20', '15/01/2024', '2024-03-01', '']);
  });

  it('ne mute pas la table source', () => {
    const t = table();
    const def = getOperationDefinition('sort_rows');
    const originalOrder = t.rows.map((r) => r.id);
    def.apply(t, { columnId: getColumnId(t, 'nom'), direction: 'asc', valueType: 'auto' }, {} as any);
    expect(t.rows.map((r) => r.id)).toEqual(originalOrder);
  });

  it('round-trip toPortable puis rebind reconstruit des params équivalents', () => {
    const t = table();
    const def = getOperationDefinition('sort_rows');
    const original: SortRowsParams = { columnId: getColumnId(t, 'note'), direction: 'desc', valueType: 'numeric' };
    const portable = def.toPortable(original, t, {} as any);
    const nameToId: Record<string, string> = { note: getColumnId(t, 'note') };
    const rebound = def.rebind(portable.params, nameToId);
    expect(rebound).toEqual(original);
  });
});
