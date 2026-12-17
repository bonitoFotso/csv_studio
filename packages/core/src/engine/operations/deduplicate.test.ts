import { beforeAll, describe, expect, it } from 'vitest';
import { registerAllOperations } from './index.ts';
import { getOperationDefinition } from '../registry.ts';
import { createTableFromRows, getColumnId } from '../table.ts';
import type { DeduplicateParams } from './deduplicate.ts';

beforeAll(() => registerAllOperations());

function sampleTable() {
  return createTableFromRows(
    't',
    ['nom', 'tel'],
    [
      { nom: 'Fotso', tel: '' },
      { nom: 'Fotso', tel: '699000000' },
      { nom: 'Kamga', tel: '677000000' },
    ],
  );
}

describe('deduplicate', () => {
  it('keep_first garde la première occurrence de chaque groupe', () => {
    const table = sampleTable();
    const def = getOperationDefinition('deduplicate');
    const params: DeduplicateParams = { keyColumnIds: [getColumnId(table, 'nom')], mode: 'exact', action: 'keep_first' };
    const { table: out, report } = def.apply(table, params, {} as any);
    expect(out.rows.map((r) => r.cells[getColumnId(table, 'tel')])).toEqual(['', '677000000']);
    expect(report.rowsRemoved).toBe(1);
  });

  it('keep_most_complete garde la ligne la plus remplie du groupe', () => {
    const table = sampleTable();
    const def = getOperationDefinition('deduplicate');
    const params: DeduplicateParams = { keyColumnIds: [getColumnId(table, 'nom')], mode: 'exact', action: 'keep_most_complete' };
    const { table: out } = def.apply(table, params, {} as any);
    expect(out.rows.map((r) => r.cells[getColumnId(table, 'tel')])).toEqual(['699000000', '677000000']);
  });

  it('merge_first_nonempty fusionne le groupe en une ligne', () => {
    const table = sampleTable();
    const def = getOperationDefinition('deduplicate');
    const params: DeduplicateParams = { keyColumnIds: [getColumnId(table, 'nom')], mode: 'exact', action: 'merge_first_nonempty' };
    const { table: out, report } = def.apply(table, params, {} as any);
    expect(out.rows).toHaveLength(2);
    expect(out.rows.map((r) => r.cells[getColumnId(table, 'tel')])).toEqual(['699000000', '677000000']);
    expect(report.rowsModified).toBe(1);
  });

  it('flag_only ne supprime rien et ajoute une colonne _doublon', () => {
    const table = sampleTable();
    const def = getOperationDefinition('deduplicate');
    const params: DeduplicateParams = { keyColumnIds: [getColumnId(table, 'nom')], mode: 'exact', action: 'flag_only' };
    const { table: out, report } = def.apply(table, params, {} as any);
    expect(out.rows).toHaveLength(3);
    expect(report.rowsRemoved).toBe(0);
    const flagCol = out.columns.find((c) => c.name === '_doublon')!;
    expect(out.rows.map((r) => r.cells[flagCol.id])).toEqual(['oui', 'oui', '']);
  });

  it('un override par groupe prime sur l\'action par défaut', () => {
    const table = sampleTable();
    const def = getOperationDefinition('deduplicate');
    const groups = table.rows.filter((r) => r.cells[getColumnId(table, 'nom')] === 'Fotso');
    const groupKey = 'Fotso';
    const params: DeduplicateParams = {
      keyColumnIds: [getColumnId(table, 'nom')],
      mode: 'exact',
      action: 'keep_first',
      groupOverrides: [{ groupKey, action: 'keep_last' }],
    };
    const { table: out } = def.apply(table, params, {} as any);
    const kept = out.rows.find((r) => r.cells[getColumnId(table, 'nom')] === 'Fotso');
    expect(kept?.cells[getColumnId(table, 'tel')]).toBe('699000000');
    expect(groups).toHaveLength(2);
  });

  it('recette rejouable : le mapping nom -> id fonctionne après rebind', () => {
    const table = sampleTable();
    const def = getOperationDefinition('deduplicate');
    const params: DeduplicateParams = { keyColumnIds: [getColumnId(table, 'nom')], mode: 'normalized', action: 'keep_first' };
    const { params: portable } = def.toPortable(params, table, {} as any);
    const rebuilt = def.rebind(portable, { nom: getColumnId(table, 'nom'), tel: getColumnId(table, 'tel') });
    expect(rebuilt).toEqual(params);
  });

  it('règles par colonne : la ligne gardée prend « oui » si un doublon a « oui »', () => {
    const table = createTableFromRows('t', ['nom', 'inscrit'], [
      { nom: 'Fotso', inscrit: 'non' },
      { nom: 'Kamga', inscrit: 'non' },
      { nom: 'Fotso', inscrit: 'oui' },
    ]);
    const def = getOperationDefinition('deduplicate');
    const inscritId = getColumnId(table, 'inscrit');
    const params: DeduplicateParams = {
      keyColumnIds: [getColumnId(table, 'nom')],
      mode: 'exact',
      action: 'keep_first',
      columnRules: [{ columnId: inscritId, rule: { kind: 'priority', values: ['oui', 'non'] } }],
    };
    const { table: out, report } = def.apply(table, params, {} as any);
    expect(out.rows.map((r) => r.cells[inscritId])).toEqual(['oui', 'non']);
    expect(out.rows[0].id).toBe(table.rows[0].id);
    expect(report.rowsModified).toBe(1);
    expect(table.rows[0].cells[inscritId]).toBe('non');
  });

  it('colonne de comptage : taille du groupe d\'origine, 1 pour une ligne unique, id déterministe', () => {
    const table = sampleTable();
    const def = getOperationDefinition('deduplicate');
    const params: DeduplicateParams = { keyColumnIds: [getColumnId(table, 'nom')], mode: 'exact', action: 'keep_first', countColumnName: 'nb_doublons' };
    let n = 0;
    const { table: out } = def.apply(table, params, { newColumnId: () => `step:c${n++}` } as any);
    const countCol = out.columns.find((c) => c.name === 'nb_doublons')!;
    expect(countCol.id).toBe('step:c0');
    expect(out.rows.map((r) => r.cells[countCol.id])).toEqual(['2', '1']);
  });

  it('round-trip toPortable/rebind avec critère, règles, valeurs forcées et comptage', () => {
    const table = sampleTable();
    const def = getOperationDefinition('deduplicate');
    const nomId = getColumnId(table, 'nom');
    const telId = getColumnId(table, 'tel');
    const params: DeduplicateParams = {
      keyColumnIds: [nomId],
      mode: 'normalized',
      action: 'keep_by_column',
      keepBy: { columnId: telId, valueType: 'number', direction: 'max' },
      columnRules: [{ columnId: telId, rule: { kind: 'concat_distinct', separator: ' ; ' } }],
      cellOverrides: [{ groupKey: 'FOTSO', columnId: telId, value: '699000000' }],
      countColumnName: 'nb',
    };
    const portable = def.toPortable(params, table, {} as any);
    expect(portable.columnNames.sort()).toEqual(['nom', 'tel']);
    expect(JSON.stringify(portable.params)).not.toContain(telId);
    const rebuilt = def.rebind(portable.params, { nom: nomId, tel: telId });
    expect(rebuilt).toEqual(params);
  });

  it('mode approché + « Pas un doublon » sur un groupe : ce groupe reste intact', () => {
    const table = createTableFromRows('t', ['nom'], [{ nom: 'Jean Dupont' }, { nom: 'Jean Dupond' }, { nom: 'Kamga Paul' }, { nom: 'Kamga Paull' }]);
    const def = getOperationDefinition('deduplicate');
    const nomId = getColumnId(table, 'nom');
    const params: DeduplicateParams = {
      keyColumnIds: [nomId],
      mode: 'fuzzy',
      fuzzy: { threshold: 85, tokenized: true },
      action: 'keep_first',
      groupOverrides: [{ groupKey: '~KAMGA PAUL', action: 'not_duplicate' }],
      countColumnName: 'nb',
    };
    const { table: out, report } = def.apply(table, params, {} as any);
    expect(out.rows.map((r) => r.cells[nomId])).toEqual(['Jean Dupont', 'Kamga Paul', 'Kamga Paull']);
    const nb = out.columns.find((c) => c.name === 'nb')!;
    expect(out.rows.map((r) => r.cells[nb.id])).toEqual(['2', '1', '1']);
    expect(report.rowsRemoved).toBe(1);
  });

  it('round-trip toPortable/rebind du mode approché avec colonnes de blocage', () => {
    const table = sampleTable();
    const def = getOperationDefinition('deduplicate');
    const nomId = getColumnId(table, 'nom');
    const telId = getColumnId(table, 'tel');
    const params: DeduplicateParams = {
      keyColumnIds: [nomId],
      mode: 'fuzzy',
      fuzzy: { threshold: 90, tokenized: false, blockingColumnIds: [telId] },
      action: 'keep_first',
    };
    const portable = def.toPortable(params, table, {} as any);
    expect(portable.columnNames.sort()).toEqual(['nom', 'tel']);
    expect(def.rebind(portable.params, { nom: nomId, tel: telId })).toEqual(params);
  });
});
