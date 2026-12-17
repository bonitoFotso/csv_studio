import { columnsThatDiffer, resolveGroup } from '@csv-studio/core/engine/dedupe.ts';
import type { CellOverride, ColumnMergeRule, DuplicateGroup, KeepByCriterion } from '@csv-studio/core/engine/dedupe.ts';
import type { Column, ColumnId } from '@csv-studio/core/engine/types.ts';
import type { DedupAction } from '@csv-studio/core/engine/operations/deduplicate.ts';
import { ACTION_LABEL } from '@/components/duplicates/dedupLabels.ts';
import { cn } from '@/lib/utils.ts';

export function DuplicateGroupBlock({
  index,
  group,
  columns,
  resolvedAction,
  overrideValue,
  onOverrideChange,
  keepBy,
  columnRules,
  cellOverrides,
  onCellPick,
}: {
  index: number;
  group: DuplicateGroup;
  columns: Column[];
  resolvedAction: DedupAction;
  overrideValue: DedupAction | 'default';
  onOverrideChange: (value: DedupAction | 'default') => void;
  keepBy?: KeepByCriterion;
  columnRules: ColumnMergeRule[];
  /** Valeurs forcées de ce groupe uniquement. */
  cellOverrides: CellOverride[];
  /** Clic sur une cellule d'un doublon : force cette valeur pour la colonne dans ce groupe (`null` = retirer le choix). */
  onCellPick: (columnId: ColumnId, value: string | null) => void;
}) {
  const columnIds = columns.map((c) => c.id);
  const differing = columnsThatDiffer(group.rows, columnIds);
  // Même résolution que l'opération `deduplicate` : l'aperçu ne peut pas diverger du résultat appliqué.
  const resolution = resolveGroup(group, resolvedAction, columnIds, {
    keepBy,
    columnRules,
    cellOverrides,
  });
  const keptId = resolution.result?.id ?? null;
  const changed = new Set(resolution.changedColumnIds);
  const forced = new Map(cellOverrides.map((o) => [o.columnId, o.value]));
  const canPick = resolvedAction !== 'flag_only' && resolvedAction !== 'not_duplicate';

  return (
    <div className="rounded-md border border-border">
      <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-alt px-2 py-1">
        <span className="text-[11.5px] font-medium text-text">
          Groupe {index + 1} · {group.rows.length} lignes
          {group.score !== undefined && (
            <span className="ml-2 font-normal text-text-muted" title="Plus faible ressemblance entre les lignes rapprochées de ce groupe">
              ressemblance {group.score} %
            </span>
          )}
          {forced.size > 0 && <span className="ml-2 font-normal text-accent">{forced.size} valeur(s) choisie(s) à la main</span>}
        </span>
        <select
          value={overrideValue}
          onChange={(e) => onOverrideChange(e.target.value as DedupAction | 'default')}
          className="h-6 rounded border border-border bg-surface px-1 text-[11px]"
          title="Action pour ce groupe uniquement"
        >
          <option value="default">Action par défaut ({ACTION_LABEL[resolvedAction]})</option>
          {(Object.keys(ACTION_LABEL) as DedupAction[]).map((a) => (
            <option key={a} value={a}>
              {ACTION_LABEL[a]}
            </option>
          ))}
        </select>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[11.5px]">
          <thead>
            <tr>
              <th className="w-16 border-b border-border px-2 py-1" />
              {columns.map((c) => (
                <th key={c.id} className="whitespace-nowrap border-b border-border px-2 py-1 text-left font-medium text-text-muted">
                  {c.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {group.rows.map((row) => {
              const status =
                resolvedAction === 'not_duplicate' ? 'conservée' : resolvedAction === 'flag_only' ? 'marquée' : row.id === keptId ? 'gardée' : 'supprimée';
              return (
                <tr key={row.id} className={cn(status === 'supprimée' && 'opacity-60')}>
                  <td className="whitespace-nowrap border-b border-border px-2 py-1 text-[10.5px] text-text-faint">{status}</td>
                  {columns.map((c) => {
                    const value = row.cells[c.id] ?? '';
                    const isDiff = differing.has(c.id);
                    const isPicked = forced.get(c.id) === value;
                    const pickable = canPick && isDiff;
                    return (
                      <td
                        key={c.id}
                        onClick={pickable ? () => onCellPick(c.id, isPicked ? null : value) : undefined}
                        title={pickable ? (isPicked ? 'Retirer ce choix' : 'Garder cette valeur pour ce groupe') : undefined}
                        className={cn(
                          'cell-value whitespace-nowrap border-b border-border px-2 py-1',
                          isDiff && 'bg-destructive-bg text-destructive',
                          pickable && 'cursor-pointer hover:outline hover:outline-1 hover:outline-accent',
                          isPicked && 'outline outline-2 -outline-offset-2 outline-accent',
                        )}
                      >
                        {value === '' ? <span className="cell-empty">vide</span> : value}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
            {resolution.result && (
              <tr className="bg-validated-bg">
                <td className="whitespace-nowrap px-2 py-1 text-[10.5px] font-medium text-validated">Résultat</td>
                {columns.map((c) => {
                  const value = resolution.result!.cells[c.id] ?? '';
                  return (
                    <td
                      key={c.id}
                      className={cn('cell-value whitespace-nowrap px-2 py-1', changed.has(c.id) && 'font-semibold text-validated')}
                      title={forced.has(c.id) ? 'Valeur choisie à la main' : changed.has(c.id) ? 'Valeur issue d’une règle de fusion' : undefined}
                    >
                      {value === '' ? <span className="cell-empty">vide</span> : value}
                      {forced.has(c.id) && <span className="ml-1 text-accent">●</span>}
                    </td>
                  );
                })}
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
