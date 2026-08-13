import { beforeAll, describe, expect, it } from 'vitest';
import { registerAllOperations } from './index.ts';
import { getOperationDefinition } from '../registry.ts';
import { createTableFromRows, getColumnId } from '../table.ts';
import type { BalancedRandomAssignParams } from './balancedRandomAssign.ts';

beforeAll(() => registerAllOperations());

function table(n: number, withContactRatio = 1) {
  const rows = Array.from({ length: n }, (_, i) => ({
    nom: `Personne ${i}`,
    contact: i < n * withContactRatio ? `06${String(i).padStart(8, '0')}` : '',
  }));
  return createTableFromRows('candidats', ['nom', 'contact'], rows);
}

function counts(values: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const v of values) out[v] = (out[v] ?? 0) + 1;
  return out;
}

describe('balanced_random_assign', () => {
  it('sans partition : répartit équitablement (écart ≤ 1) sur toutes les étiquettes', () => {
    const t = table(23);
    const def = getOperationDefinition('balanced_random_assign');
    const params: BalancedRandomAssignParams = {
      target: { kind: 'new', name: 'appelant' },
      labels: ['ap1', 'ap2', 'ap3', 'ap4', 'ap5'],
      partitions: [],
      seed: 42,
    };
    const { table: out, report } = def.apply(t, params, {} as any);
    const col = out.columns.find((c) => c.name === 'appelant')!;
    const values = out.rows.map((r) => r.cells[col.id]);
    expect(values).toHaveLength(23);
    expect(values.every((v) => params.labels.includes(v))).toBe(true);
    const c = counts(values);
    for (const label of params.labels) expect(Math.abs((c[label] ?? 0) - 23 / 5)).toBeLessThanOrEqual(1);
    expect(report.rowsModified).toBe(23);
  });

  it('avec une condition "contact non vide" : les deux lots (avec/sans contact) sont équilibrés indépendamment', () => {
    const t = table(30, 0.6); // 18 lignes avec contact, 12 sans
    const def = getOperationDefinition('balanced_random_assign');
    const contactId = getColumnId(t, 'contact');
    const params: BalancedRandomAssignParams = {
      target: { kind: 'new', name: 'appelant' },
      labels: ['ap1', 'ap2', 'ap3'],
      partitions: [
        { root: { kind: 'group', operator: 'and', conditions: [{ kind: 'condition', columnId: contactId, operator: 'is_not_empty' }] } },
      ],
      seed: 7,
    };
    const { table: out } = def.apply(t, params, {} as any);
    const col = out.columns.find((c) => c.name === 'appelant')!;
    const withContact = out.rows.filter((r) => r.cells[contactId] !== '').map((r) => r.cells[col.id]);
    const withoutContact = out.rows.filter((r) => r.cells[contactId] === '').map((r) => r.cells[col.id]);
    expect(withContact).toHaveLength(18);
    expect(withoutContact).toHaveLength(12);
    const cWith = counts(withContact);
    const cWithout = counts(withoutContact);
    for (const label of params.labels) {
      expect(Math.abs((cWith[label] ?? 0) - 18 / 3)).toBeLessThanOrEqual(1);
      expect(Math.abs((cWithout[label] ?? 0) - 12 / 3)).toBeLessThanOrEqual(1);
    }
  });

  it('déterminisme : même table + mêmes params (même seed) → même affectation à chaque appel', () => {
    const t = table(17);
    const def = getOperationDefinition('balanced_random_assign');
    const params: BalancedRandomAssignParams = {
      target: { kind: 'new', name: 'appelant' },
      labels: ['ap1', 'ap2', 'ap3'],
      partitions: [],
      seed: 123,
    };
    const first = def.apply(t, params, {} as any);
    const second = def.apply(t, params, {} as any);
    const colFirst = first.table.columns.find((c) => c.name === 'appelant')!;
    const colSecond = second.table.columns.find((c) => c.name === 'appelant')!;
    expect(first.table.rows.map((r) => r.cells[colFirst.id])).toEqual(second.table.rows.map((r) => r.cells[colSecond.id]));
  });

  it('ne mute pas la table source', () => {
    const t = table(10);
    const def = getOperationDefinition('balanced_random_assign');
    const originalRows = JSON.parse(JSON.stringify(t.rows));
    def.apply(t, { target: { kind: 'new', name: 'appelant' }, labels: ['ap1', 'ap2'], partitions: [], seed: 1 }, {} as any);
    expect(t.rows).toEqual(originalRows);
  });

  it('colonne existante : réutilisée, aucune colonne créée', () => {
    const t = table(6);
    const def = getOperationDefinition('balanced_random_assign');
    const nomId = getColumnId(t, 'nom');
    const params: BalancedRandomAssignParams = {
      target: { kind: 'existing', columnId: nomId },
      labels: ['a', 'b'],
      partitions: [],
      seed: 5,
    };
    const { table: out } = def.apply(t, params, {} as any);
    expect(out.columns).toHaveLength(2);
    expect(out.rows.every((r) => params.labels.includes(r.cells[nomId]))).toBe(true);
  });

  it('erreur si labels est vide', () => {
    const t = table(3);
    const def = getOperationDefinition('balanced_random_assign');
    expect(() => def.apply(t, { target: { kind: 'new', name: 'x' }, labels: [], partitions: [], seed: 1 }, {} as any)).toThrow();
  });

  it('round-trip toPortable puis rebind reconstruit des params équivalents', () => {
    const t = table(5);
    const def = getOperationDefinition('balanced_random_assign');
    const contactId = getColumnId(t, 'contact');
    const original: BalancedRandomAssignParams = {
      target: { kind: 'new', name: 'appelant' },
      labels: ['ap1', 'ap2'],
      partitions: [
        { root: { kind: 'group', operator: 'and', conditions: [{ kind: 'condition', columnId: contactId, operator: 'is_not_empty' }] } },
      ],
      seed: 99,
    };
    const portable = def.toPortable(original, t, {} as any);
    const nameToId: Record<string, string> = { contact: contactId };
    const rebound = def.rebind(portable.params, nameToId);
    expect(rebound).toEqual(original);
  });
});
