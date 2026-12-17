import type { MergeRule, MergeRuleKind } from '@csv-studio/core/engine/dedupe.ts';
import type { Column, ColumnId } from '@csv-studio/core/engine/types.ts';
import { Input } from '@/components/ui/input.tsx';
import { RULE_LABEL, defaultRule } from '@/components/duplicates/dedupLabels.ts';

/**
 * Règle de fusion pour chaque colonne qui diffère dans au moins un groupe. Pré-rempli par
 * `suggestMergeRules` (core) ; « Valeur de la ligne gardée » retire la règle de la colonne.
 */
export function MergeRulesPanel({
  columns,
  columnIds,
  rules,
  distinctValues,
  onChange,
  onResetSuggestions,
}: {
  columns: Column[];
  columnIds: ColumnId[];
  rules: Map<ColumnId, MergeRule>;
  distinctValues: (columnId: ColumnId) => string[];
  onChange: (columnId: ColumnId, rule: MergeRule | null) => void;
  onResetSuggestions: () => void;
}) {
  const nameOf = (id: ColumnId) => columns.find((c) => c.id === id)?.name ?? id;

  return (
    <div className="rounded-md border border-border">
      <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-alt px-2.5 py-1.5">
        <span className="text-[12px] font-medium text-text">Valeur à garder par colonne</span>
        <button type="button" className="text-[11.5px] text-accent hover:underline" onClick={onResetSuggestions}>
          Revenir aux suggestions
        </button>
      </div>
      {columnIds.length === 0 ? (
        <p className="px-2.5 py-2 text-[12px] text-text-faint">Les doublons ont les mêmes valeurs partout : aucune règle à choisir.</p>
      ) : (
        <div className="max-h-48 divide-y divide-border overflow-y-auto">
          {columnIds.map((id) => {
            const rule = rules.get(id) ?? null;
            return (
              <div key={id} className="flex flex-wrap items-center gap-2 px-2.5 py-1.5 text-[12px]">
                <span className="cell-value w-40 truncate font-medium" title={nameOf(id)}>
                  {nameOf(id)}
                </span>
                <select
                  className="h-7 rounded border border-border bg-surface px-1 text-[12px]"
                  value={rule?.kind ?? 'none'}
                  onChange={(e) => {
                    const kind = e.target.value as MergeRuleKind | 'none';
                    onChange(id, kind === 'none' ? null : defaultRule(kind, distinctValues(id)));
                  }}
                >
                  {(Object.keys(RULE_LABEL) as (MergeRuleKind | 'none')[]).map((k) => (
                    <option key={k} value={k}>
                      {RULE_LABEL[k]}
                    </option>
                  ))}
                </select>
                {rule?.kind === 'priority' && <PriorityEditor values={rule.values} onChange={(values) => onChange(id, { kind: 'priority', values })} />}
                {rule?.kind === 'concat_distinct' && (
                  <label className="flex items-center gap-1 text-text-muted">
                    séparateur
                    <Input
                      className="h-7 w-16"
                      value={rule.separator}
                      onChange={(e) => onChange(id, { kind: 'concat_distinct', separator: e.target.value })}
                    />
                  </label>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Ordre de priorité : la première valeur présente dans le groupe l'emporte. Cliquer une valeur la fait passer en tête. */
function PriorityEditor({ values, onChange }: { values: string[]; onChange: (values: string[]) => void }) {
  if (values.length === 0) return <span className="text-text-faint">aucune valeur</span>;
  return (
    <div className="flex flex-wrap items-center gap-1" title="Cliquer une valeur pour la mettre en tête de priorité">
      {values.map((v, i) => (
        <button
          key={v}
          type="button"
          onClick={() => onChange([v, ...values.filter((x) => x !== v)])}
          className={
            i === 0
              ? 'cell-value rounded border border-validated bg-validated-bg px-1.5 py-0.5 text-[11.5px] font-medium text-validated'
              : 'cell-value rounded border border-border px-1.5 py-0.5 text-[11.5px] text-text-muted hover:border-accent'
          }
        >
          {i + 1}. {v}
        </button>
      ))}
    </div>
  );
}
