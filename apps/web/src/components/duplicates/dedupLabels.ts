import { normalizeForComparison } from '@csv-studio/core/engine/normalize.ts';
import type { DuplicateGroup, MergeRule, MergeRuleKind } from '@csv-studio/core/engine/dedupe.ts';
import type { ColumnId } from '@csv-studio/core/engine/types.ts';
import type { DedupAction } from '@csv-studio/core/engine/operations/deduplicate.ts';

export const ACTION_LABEL: Record<DedupAction, string> = {
  keep_first: 'Garder la première',
  keep_last: 'Garder la dernière',
  keep_most_complete: 'Garder la plus complète',
  keep_by_column: 'Garder selon un critère',
  merge_first_nonempty: 'Fusionner (1re valeur non vide)',
  flag_only: 'Marquer seulement',
  not_duplicate: 'Pas un doublon',
};

export const RULE_LABEL: Record<MergeRuleKind | 'none', string> = {
  none: 'Valeur de la ligne gardée',
  priority: 'Valeur prioritaire…',
  first_nonempty: '1re valeur non vide',
  last_nonempty: 'Dernière valeur non vide',
  max_number: 'Plus grand nombre',
  min_number: 'Plus petit nombre',
  sum: 'Somme',
  latest_date: 'Date la plus récente',
  earliest_date: 'Date la plus ancienne',
  longest: 'Texte le plus long',
  most_frequent: 'Valeur la plus fréquente',
  concat_distinct: 'Concaténer les valeurs distinctes',
};

/** Nombre maximal de valeurs proposées dans l'ordre de priorité d'une colonne. */
const MAX_PRIORITY_VALUES = 20;

/** Valeurs distinctes (casse/accents ignorés, 1re graphie conservée) d'une colonne dans les lignes en doublon, les plus fréquentes d'abord. */
export function distinctGroupValues(groups: DuplicateGroup[], columnId: ColumnId): string[] {
  const counts = new Map<string, { value: string; count: number }>();
  for (const g of groups) {
    for (const r of g.rows) {
      const v = (r.cells[columnId] ?? '').trim();
      if (v === '') continue;
      const key = normalizeForComparison(v);
      const entry = counts.get(key);
      if (entry) entry.count++;
      else counts.set(key, { value: v, count: 1 });
    }
  }
  return [...counts.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, MAX_PRIORITY_VALUES)
    .map((e) => e.value);
}

/** Règle par défaut quand l'utilisateur choisit un type de règle dans la liste. */
export function defaultRule(kind: MergeRuleKind, distinctValues: string[]): MergeRule {
  if (kind === 'priority') return { kind, values: distinctValues };
  if (kind === 'concat_distinct') return { kind, separator: ' ; ' };
  return { kind };
}

export function cellOverrideKey(groupKey: string, columnId: ColumnId): string {
  return `${groupKey}\u0000${columnId}`;
}
