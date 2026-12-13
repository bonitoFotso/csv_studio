import { beforeAll, describe, expect, it } from 'vitest';
import { registerAllOperations } from '@csv-studio/core/engine/operations/index.ts';
import { addStep, createOperation, createPipeline } from '@csv-studio/core/engine/pipeline.ts';
import { createTableFromRows, getColumnId } from '@csv-studio/core/engine/table.ts';
import type { AppendRowsParams } from '@csv-studio/core/engine/operations/appendRows.ts';
import type { Table } from '@csv-studio/core/engine/types.ts';
import { buildReplayJob, dependencyRefs, dependsOn, refsKey, runReplayJob, type LinkableEntry, type TableLink } from './linkedTables.ts';

beforeAll(() => registerAllOperations());

function entry(id: string, table: Table, extra: Partial<LinkableEntry> = {}): LinkableEntry {
  return { id, displayName: table.name, sourceTable: table, pipeline: createPipeline(table.id), auxiliaryTables: {}, ...extra };
}

/** A ajoute (append_rows) les lignes de B ; `snapshot` est la copie stockée dans A au moment du choix. */
function appendSetup(link: TableLink | null) {
  const a = createTableFromRows('A', ['nom'], [{ nom: 'Fotso' }]);
  const b = createTableFromRows('B', ['nom'], [{ nom: 'Kamga' }, { nom: 'Ngo' }]);
  const snapshot: Table = { ...b, id: 'snap-b', name: 'B' };
  const params: AppendRowsParams = { sourceTableId: 'snap-b', columnMapping: [{ targetColumnId: getColumnId(a, 'nom'), sourceColumnId: getColumnId(b, 'nom') }] };
  const pipelineA = addStep(createPipeline(a.id), createOperation('append_rows', params));
  const entries: Record<string, LinkableEntry> = {
    A: entry('A', a, { pipeline: pipelineA, auxiliaryTables: { 'snap-b': snapshot }, linkedTables: link ? { 'snap-b': link } : {} }),
    B: entry('B', b),
  };
  return { a, b, entries };
}

/** Étape « garder seulement les lignes où la colonne vaut `value` ». */
function keepOnly(columnId: string, value: string) {
  return createOperation('filter_rows', {
    root: { kind: 'group', operator: 'and', conditions: [{ kind: 'condition', columnId, operator: 'eq', value }] },
    action: 'keep',
  });
}

function names(t: Table): string[] {
  const col = t.columns.find((c) => c.name === 'nom')!;
  return t.rows.map((r) => r.cells[col.id]);
}

describe('liens vivants entre onglets', () => {
  it('copie figée : une modification ultérieure de l\'onglet B ne change pas le résultat de A', () => {
    const { b, entries } = appendSetup(null);
    // B filtre ensuite « Ngo » hors de sa table : sans lien, A garde la copie prise au moment du choix.
    const nomB = getColumnId(b, 'nom');
    entries.B = { ...entries.B, pipeline: addStep(entries.B.pipeline, keepOnly(nomB, 'Kamga')) };
    const { job } = buildReplayJob('A', entries);
    expect(names(runReplayJob(job).table)).toEqual(['Fotso', 'Kamga', 'Ngo']);
  });

  it('lien vivant sur le résultat : suit le pipeline actuel de l\'onglet B', () => {
    const { b, entries } = appendSetup({ entryId: 'B', use: 'result' });
    const nomB = getColumnId(b, 'nom');
    entries.B = { ...entries.B, pipeline: addStep(entries.B.pipeline, keepOnly(nomB, 'Kamga')) };
    const { job, broken } = buildReplayJob('A', entries);
    const result = runReplayJob(job);
    expect(broken).toEqual([]);
    expect(names(result.table)).toEqual(['Fotso', 'Kamga']);
    // La table recalculée garde l'id référencé par l'étape et le nom de la copie (traçabilité, recettes).
    expect(result.linkedAuxiliaryTables.map((t) => [t.id, t.name, t.rows.length])).toEqual([['snap-b', 'B', 1]]);
  });

  it('lien vivant sur le fichier d\'origine : ignore le pipeline de B mais suit un changement de son fichier source', () => {
    const { b, entries } = appendSetup({ entryId: 'B', use: 'source' });
    const nomB = getColumnId(b, 'nom');
    const grown: Table = { ...b, rows: [...b.rows, { id: 'r-new', cells: { [nomB]: 'Mbarga' } }] };
    entries.B = {
      ...entries.B,
      sourceTable: grown,
      pipeline: addStep(entries.B.pipeline, keepOnly(nomB, 'Kamga')),
    };
    expect(names(runReplayJob(buildReplayJob('A', entries).job).table)).toEqual(['Fotso', 'Kamga', 'Ngo', 'Mbarga']);
  });

  it('onglet lié fermé : repli sur la copie stockée, lien signalé comme rompu', () => {
    const { entries } = appendSetup({ entryId: 'B', use: 'result' });
    delete entries.B;
    const { job, broken } = buildReplayJob('A', entries);
    expect(broken).toEqual([{ auxTableId: 'snap-b', entryId: 'B', reason: 'missing' }]);
    expect(names(runReplayJob(job).table)).toEqual(['Fotso', 'Kamga', 'Ngo']);
  });

  it('cycle A -> B -> A : jamais de récursion infinie, le lien qui reboucle est signalé', () => {
    const { entries } = appendSetup({ entryId: 'B', use: 'result' });
    entries.B = { ...entries.B, linkedTables: { 'snap-a': { entryId: 'A', use: 'result' } } };
    const { broken } = buildReplayJob('A', entries);
    expect(broken).toEqual([{ auxTableId: 'snap-a', entryId: 'A', reason: 'cycle' }]);
    expect(dependsOn(entries, 'B', 'A')).toBe(true);
    expect(dependsOn(entries, 'A', 'B')).toBe(true);
  });

  it('dependsOn : un onglet sans lien ne dépend que de lui-même', () => {
    const { entries } = appendSetup(null);
    expect(dependsOn(entries, 'B', 'A')).toBe(false);
    expect(dependsOn(entries, 'A', 'A')).toBe(true);
  });

  it('clé de dépendances : change quand l\'onglet lié change, pas quand un onglet sans rapport change', () => {
    const { entries } = appendSetup({ entryId: 'B', use: 'result' });
    const c = createTableFromRows('C', ['x'], [{ x: '1' }]);
    entries.C = entry('C', c);
    const before = refsKey(dependencyRefs('A', entries));

    entries.C = { ...entries.C, pipeline: { ...entries.C.pipeline } };
    expect(refsKey(dependencyRefs('A', entries))).toBe(before);

    entries.B = { ...entries.B, pipeline: { ...entries.B.pipeline } };
    expect(refsKey(dependencyRefs('A', entries))).not.toBe(before);
  });
});
