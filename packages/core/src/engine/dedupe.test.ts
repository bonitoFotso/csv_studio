import { describe, expect, it } from 'vitest';
import { createTableFromRows, getColumnId } from './table.ts';
import {
  applyMergeRule,
  columnsThatDiffer,
  computeDuplicateGroups,
  mergeFirstNonEmpty,
  mostCompleteRow,
  resolveGroup,
  rowByCriterion,
  suggestMergeRules,
} from './dedupe.ts';

describe('computeDuplicateGroups', () => {
  it('regroupe en mode exact uniquement les valeurs identiques', () => {
    const table = createTableFromRows('t', ['nom'], [{ nom: 'Fotso' }, { nom: 'fotso' }, { nom: 'Kamga' }]);
    const groups = computeDuplicateGroups(table, [getColumnId(table, 'nom')], 'exact');
    expect(groups).toHaveLength(0);
  });

  it('regroupe en mode normalisé malgré casse/accents/espaces différents', () => {
    const table = createTableFromRows('t', ['nom'], [{ nom: '  Fotso ' }, { nom: 'FOTSO' }, { nom: 'Kamga' }]);
    const groups = computeDuplicateGroups(table, [getColumnId(table, 'nom')], 'normalized');
    expect(groups).toHaveLength(1);
    expect(groups[0].rows).toHaveLength(2);
  });

  it('clé composite sur plusieurs colonnes', () => {
    const table = createTableFromRows(
      't',
      ['nom', 'annee'],
      [
        { nom: 'Fotso', annee: '1998' },
        { nom: 'Fotso', annee: '2000' },
        { nom: 'Fotso', annee: '1998' },
      ],
    );
    const groups = computeDuplicateGroups(table, [getColumnId(table, 'nom'), getColumnId(table, 'annee')], 'exact');
    expect(groups).toHaveLength(1);
    expect(groups[0].rows).toHaveLength(2);
  });
});

describe('mostCompleteRow', () => {
  it('choisit la ligne avec le moins de cases vides', () => {
    const table = createTableFromRows(
      't',
      ['nom', 'tel', 'email'],
      [
        { nom: 'Fotso', tel: '', email: '' },
        { nom: 'Fotso', tel: '699000000', email: 'f@x.com' },
      ],
    );
    const best = mostCompleteRow(table.rows);
    expect(best.cells[getColumnId(table, 'tel')]).toBe('699000000');
  });
});

describe('mergeFirstNonEmpty', () => {
  it('prend la première valeur non vide par colonne', () => {
    const table = createTableFromRows(
      't',
      ['nom', 'tel'],
      [
        { nom: 'Fotso', tel: '' },
        { nom: '', tel: '699000000' },
      ],
    );
    const merged = mergeFirstNonEmpty(
      table.rows,
      table.columns.map((c) => c.id),
    );
    expect(merged.cells[getColumnId(table, 'nom')]).toBe('Fotso');
    expect(merged.cells[getColumnId(table, 'tel')]).toBe('699000000');
    expect(merged.id).toBe(table.rows[0].id);
  });
});

describe('columnsThatDiffer', () => {
  it('détecte uniquement les colonnes dont une valeur diverge dans le groupe', () => {
    const table = createTableFromRows(
      't',
      ['nom', 'ville'],
      [
        { nom: 'Fotso', ville: 'Douala' },
        { nom: 'Fotso', ville: 'Yaoundé' },
      ],
    );
    const diff = columnsThatDiffer(
      table.rows,
      table.columns.map((c) => c.id),
    );
    expect(diff.has(getColumnId(table, 'ville'))).toBe(true);
    expect(diff.has(getColumnId(table, 'nom'))).toBe(false);
  });
});

describe('applyMergeRule', () => {
  it('priority : la première valeur de la liste présente dans le groupe, sans tenir compte de la casse', () => {
    expect(applyMergeRule(['non', 'OUI', ''], { kind: 'priority', values: ['oui', 'non'] })).toBe('OUI');
    expect(applyMergeRule(['non', 'oui'], { kind: 'priority', values: ['non', 'oui'] })).toBe('non');
    expect(applyMergeRule(['peut-être'], { kind: 'priority', values: ['oui'] })).toBeNull();
  });

  it('first_nonempty / last_nonempty ignorent les vides', () => {
    expect(applyMergeRule(['', 'a', 'b', ''], { kind: 'first_nonempty' })).toBe('a');
    expect(applyMergeRule(['', 'a', 'b', ''], { kind: 'last_nonempty' })).toBe('b');
    expect(applyMergeRule(['', '  '], { kind: 'first_nonempty' })).toBeNull();
  });

  it('max_number / min_number gardent la valeur telle qu\'écrite (virgule française)', () => {
    expect(applyMergeRule(['12,5', '', '3', 'abc'], { kind: 'max_number' })).toBe('12,5');
    expect(applyMergeRule(['12,5', '3'], { kind: 'min_number' })).toBe('3');
    expect(applyMergeRule(['abc'], { kind: 'max_number' })).toBeNull();
  });

  it('sum additionne les nombres lisibles, vide ignoré (jamais compté comme zéro)', () => {
    expect(applyMergeRule(['1 000', '', '2500'], { kind: 'sum' })).toBe('3500');
    expect(applyMergeRule(['', 'x'], { kind: 'sum' })).toBeNull();
  });

  it('latest_date / earliest_date comparent les dates JJ/MM/AAAA et AAAA-MM-JJ', () => {
    expect(applyMergeRule(['03/02/2024', '2024-05-01', '10/01/2024'], { kind: 'latest_date' })).toBe('2024-05-01');
    expect(applyMergeRule(['03/02/2024', '2024-05-01', '10/01/2024'], { kind: 'earliest_date' })).toBe('10/01/2024');
  });

  it('longest, most_frequent, concat_distinct', () => {
    expect(applyMergeRule(['court', 'beaucoup plus long'], { kind: 'longest' })).toBe('beaucoup plus long');
    expect(applyMergeRule(['Douala', 'Yaoundé', 'douala'], { kind: 'most_frequent' })).toBe('Douala');
    expect(applyMergeRule(['677', '', '699', '677 '], { kind: 'concat_distinct', separator: ' ; ' })).toBe('677 ; 699');
  });
});

describe('rowByCriterion', () => {
  it('garde la ligne dont la date est la plus récente ; une valeur illisible perd', () => {
    const table = createTableFromRows('t', ['nom', 'date'], [
      { nom: 'A', date: '01/01/2024' },
      { nom: 'A', date: 'inconnue' },
      { nom: 'A', date: '15/03/2024' },
    ]);
    const dateId = getColumnId(table, 'date');
    expect(rowByCriterion(table.rows, { columnId: dateId, valueType: 'date', direction: 'max' }).id).toBe(table.rows[2].id);
    expect(rowByCriterion(table.rows, { columnId: dateId, valueType: 'date', direction: 'min' }).id).toBe(table.rows[0].id);
  });
});

describe('resolveGroup', () => {
  const table = createTableFromRows('t', ['nom', 'inscrit', 'note'], [
    { nom: 'Fotso', inscrit: 'non', note: '12' },
    { nom: 'Fotso', inscrit: 'oui', note: '15' },
  ]);
  const [nomId, inscritId, noteId] = ['nom', 'inscrit', 'note'].map((n) => getColumnId(table, n));
  const group = computeDuplicateGroups(table, [nomId], 'exact')[0];
  const columnIds = table.columns.map((c) => c.id);

  it('applique les règles par colonne à la ligne gardée, sans muter la source', () => {
    const res = resolveGroup(group, 'keep_first', columnIds, { columnRules: [{ columnId: inscritId, rule: { kind: 'priority', values: ['oui', 'non'] } }] });
    expect(res.result?.id).toBe(table.rows[0].id);
    expect(res.result?.cells[inscritId]).toBe('oui');
    expect(res.result?.cells[noteId]).toBe('12');
    expect(res.droppedRowIds).toEqual([table.rows[1].id]);
    expect(res.changedColumnIds).toEqual([inscritId]);
    expect(table.rows[0].cells[inscritId]).toBe('non');
  });

  it('une valeur forcée à la main prime sur la règle, pour son groupe uniquement', () => {
    const res = resolveGroup(group, 'keep_first', columnIds, {
      columnRules: [{ columnId: inscritId, rule: { kind: 'priority', values: ['oui'] } }],
      cellOverrides: [
        { groupKey: group.key, columnId: inscritId, value: 'non' },
        { groupKey: 'autre', columnId: noteId, value: '0' },
      ],
    });
    expect(res.result?.cells[inscritId]).toBe('non');
    expect(res.result?.cells[noteId]).toBe('12');
  });

  it('flag_only ne résout rien', () => {
    expect(resolveGroup(group, 'flag_only', columnIds)).toEqual({ result: null, droppedRowIds: [], changedColumnIds: [] });
  });

  it('keep_by_column garde la ligne au critère', () => {
    const res = resolveGroup(group, 'keep_by_column', columnIds, { keepBy: { columnId: noteId, valueType: 'number', direction: 'max' } });
    expect(res.result?.id).toBe(table.rows[1].id);
  });
});

describe('suggestMergeRules', () => {
  it('propose une règle par colonne qui diffère, selon les valeurs présentes', () => {
    const table = createTableFromRows('t', ['nom', 'inscrit', 'date', 'montant', 'ville', 'fixe'], [
      { nom: 'A', inscrit: 'Non', date: '01/01/2024', montant: '1000', ville: 'Douala', fixe: 'x' },
      { nom: 'A', inscrit: 'oui', date: '02/01/2024', montant: '2000', ville: '', fixe: 'x' },
    ]);
    const id = (n: string) => getColumnId(table, n);
    const groups = computeDuplicateGroups(table, [id('nom')], 'exact');
    const rules = suggestMergeRules(table, groups, [id('nom')]);
    expect(rules).toEqual([
      { columnId: id('inscrit'), rule: { kind: 'priority', values: ['oui', 'Non'] } },
      { columnId: id('date'), rule: { kind: 'latest_date' } },
      { columnId: id('montant'), rule: { kind: 'max_number' } },
      { columnId: id('ville'), rule: { kind: 'first_nonempty' } },
    ]);
  });
});

describe('computeDuplicateGroups — mode approché', () => {
  const table = createTableFromRows('t', ['nom', 'ville'], [
    { nom: 'Jean Dupont', ville: 'Douala' },
    { nom: 'Kamga Paul', ville: 'Yaoundé' },
    { nom: 'Jean Dupond', ville: 'Douala' },
    { nom: 'Dupont Jean', ville: 'Bafoussam' },
    { nom: '', ville: 'Douala' },
    { nom: '', ville: 'Douala' },
    { nom: 'Marie Ngo', ville: 'Douala' },
  ]);
  const nomId = getColumnId(table, 'nom');
  const villeId = getColumnId(table, 'ville');

  it('regroupe les fautes de frappe et l’ordre inversé des mots, dans l’ordre de la table', () => {
    const groups = computeDuplicateGroups(table, [nomId], 'fuzzy', { threshold: 85, tokenized: true });
    expect(groups).toHaveLength(1);
    expect(groups[0].rows.map((r) => r.cells[nomId])).toEqual(['Jean Dupont', 'Jean Dupond', 'Dupont Jean']);
    expect(groups[0].key).toBe('~DUPONT JEAN');
    expect(groups[0].score).toBeGreaterThanOrEqual(85);
    expect(groups[0].score).toBeLessThan(100);
  });

  it('sans ordre de mots indifférent, « Dupont Jean » reste à part', () => {
    const groups = computeDuplicateGroups(table, [nomId], 'fuzzy', { threshold: 85, tokenized: false });
    expect(groups[0].rows.map((r) => r.cells[nomId])).toEqual(['Jean Dupont', 'Jean Dupond']);
  });

  it('les clés vides ne sont jamais des doublons approchés', () => {
    const groups = computeDuplicateGroups(table, [nomId], 'fuzzy', { threshold: 50, tokenized: true });
    expect(groups.flatMap((g) => g.rows).some((r) => r.cells[nomId] === '')).toBe(false);
  });

  it('une colonne de blocage empêche de rapprocher des lignes de villes différentes', () => {
    const groups = computeDuplicateGroups(table, [nomId], 'fuzzy', { threshold: 85, tokenized: true, blockingColumnIds: [villeId] });
    expect(groups[0].rows.map((r) => r.cells[nomId])).toEqual(['Jean Dupont', 'Jean Dupond']);
  });

  it('un seuil à 100 ne garde que les clés identiques après normalisation', () => {
    const t2 = createTableFromRows('t', ['nom'], [{ nom: 'Fotso' }, { nom: 'FOTSO ' }, { nom: 'Fotsoo' }]);
    const groups = computeDuplicateGroups(t2, [getColumnId(t2, 'nom')], 'fuzzy', { threshold: 100, tokenized: false });
    expect(groups).toHaveLength(1);
    expect(groups[0].rows).toHaveLength(2);
    expect(groups[0].score).toBe(100);
  });

  it('les clés exactes/normalisées gardent leur format (compatibilité des groupOverrides enregistrés)', () => {
    const t2 = createTableFromRows('t', ['a', 'b'], [{ a: 'x', b: 'y' }, { a: 'x', b: 'y' }]);
    const groups = computeDuplicateGroups(t2, [getColumnId(t2, 'a'), getColumnId(t2, 'b')], 'exact');
    expect(groups[0].key).toBe('x\u0001y');
  });
});
