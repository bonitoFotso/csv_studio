import * as React from 'react';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Input } from '@/components/ui/input.tsx';
import { Checkbox } from '@/components/ui/checkbox.tsx';
import { resolveGroup, suggestMergeRules } from '@csv-studio/core/engine/dedupe.ts';
import type { CellOverride, DedupMode, KeepByCriterion, MergeRule } from '@csv-studio/core/engine/dedupe.ts';
import { addStep, createOperation } from '@csv-studio/core/engine/pipeline.ts';
import { cloneTableWithRows } from '@csv-studio/core/engine/table.ts';
import type { DeduplicateParams, DedupAction } from '@csv-studio/core/engine/operations/deduplicate.ts';
import type { ColumnId, Pipeline, Table as EngineTable } from '@csv-studio/core/engine/types.ts';
import { useWorkspace } from '@/state/workspace.tsx';
import { useWorkerCall } from '@/hooks/useWorkerCall.ts';
import { workerClient } from '@/worker/client.ts';
import { DuplicateGroupBlock } from '@/components/duplicates/DuplicateGroupBlock.tsx';
import { MergeRulesPanel } from '@/components/duplicates/MergeRulesPanel.tsx';
import { ACTION_LABEL, cellOverrideKey, distinctGroupValues } from '@/components/duplicates/dedupLabels.ts';

const PAGE_SIZE = 30;

export function DuplicatesDialog({
  entryId,
  table,
  pipeline,
  open,
  onOpenChange,
}: {
  entryId: string;
  table: EngineTable;
  pipeline: Pipeline;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { setPipeline, importTable } = useWorkspace();
  const [keyColumnIds, setKeyColumnIds] = React.useState<Set<ColumnId>>(new Set());
  const [mode, setMode] = React.useState<DedupMode>('normalized');
  const [defaultAction, setDefaultAction] = React.useState<DedupAction>('keep_most_complete');
  const [flagColumnName, setFlagColumnName] = React.useState('_doublon');
  const [overrides, setOverrides] = React.useState<Map<string, DedupAction>>(new Map());
  const [visibleCount, setVisibleCount] = React.useState(PAGE_SIZE);
  const [keepBy, setKeepBy] = React.useState<{ columnId: ColumnId | ''; valueType: KeepByCriterion['valueType']; direction: KeepByCriterion['direction'] }>({
    columnId: '',
    valueType: 'date',
    direction: 'max',
  });
  const [rules, setRules] = React.useState<Map<ColumnId, MergeRule>>(new Map());
  const [cellOverrides, setCellOverrides] = React.useState<Map<string, CellOverride>>(new Map());
  const [countEnabled, setCountEnabled] = React.useState(false);
  const [countColumnName, setCountColumnName] = React.useState('nb_doublons');

  React.useEffect(() => {
    if (open) {
      setKeyColumnIds(new Set());
      setMode('normalized');
      setDefaultAction('keep_most_complete');
      setFlagColumnName('_doublon');
      setOverrides(new Map());
      setVisibleCount(PAGE_SIZE);
      setKeepBy({ columnId: '', valueType: 'date', direction: 'max' });
      setCellOverrides(new Map());
      setCountEnabled(false);
      setCountColumnName('nb_doublons');
    }
  }, [open]);

  const { data: groupsResult, loading: groupsLoading } = useWorkerCall(
    () => (keyColumnIds.size === 0 ? null : workerClient.computeDuplicateGroups(table, [...keyColumnIds], mode)),
    [table, keyColumnIds, mode],
  );
  const groups = React.useMemo(() => groupsResult ?? [], [groupsResult]);

  // Règles proposées d'après les valeurs des doublons ; réappliquées à chaque nouveau calcul des groupes.
  const suggestions = React.useMemo(() => suggestMergeRules(table, groups, [...keyColumnIds]), [table, groups, keyColumnIds]);
  const differingColumnIds = React.useMemo(() => suggestions.map((r) => r.columnId), [suggestions]);
  const resetRules = React.useCallback(() => setRules(new Map(suggestions.map((r) => [r.columnId, r.rule]))), [suggestions]);
  React.useEffect(() => resetRules(), [resetRules]);

  const columnRules = React.useMemo(() => [...rules.entries()].map(([columnId, rule]) => ({ columnId, rule })), [rules]);
  const cellOverrideList = React.useMemo(() => [...cellOverrides.values()], [cellOverrides]);
  const keepByCriterion: KeepByCriterion | undefined = keepBy.columnId ? { ...keepBy, columnId: keepBy.columnId } : undefined;

  const totalDuplicateRows = groups.reduce((sum, g) => sum + g.rows.length, 0);

  const resolvedAction = (groupKey: string): DedupAction => overrides.get(groupKey) ?? defaultAction;

  const usesKeepBy = defaultAction === 'keep_by_column' || [...overrides.values()].includes('keep_by_column');
  const keepByMissing = usesKeepBy && !keepByCriterion;

  const estimatedRemoved = groups.reduce((sum, g) => {
    const action = resolvedAction(g.key);
    return sum + (action === 'flag_only' ? 0 : g.rows.length - 1);
  }, 0);

  const toggleKeyColumn = (id: ColumnId) => {
    setKeyColumnIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setOverrides(new Map());
    setCellOverrides(new Map());
  };

  const pickCell = (groupKey: string, columnId: ColumnId, value: string | null) => {
    setCellOverrides((prev) => {
      const next = new Map(prev);
      const k = cellOverrideKey(groupKey, columnId);
      if (value === null) next.delete(k);
      else next.set(k, { groupKey, columnId, value });
      return next;
    });
  };

  const setRule = (columnId: ColumnId, rule: MergeRule | null) => {
    setRules((prev) => {
      const next = new Map(prev);
      if (rule) next.set(columnId, rule);
      else next.delete(columnId);
      return next;
    });
  };

  const setOverride = (groupKey: string, value: DedupAction | 'default') => {
    setOverrides((prev) => {
      const next = new Map(prev);
      if (value === 'default') next.delete(groupKey);
      else next.set(groupKey, value);
      return next;
    });
  };

  const apply = () => {
    if (groups.length === 0 || keepByMissing) return;
    const params: DeduplicateParams = {
      keyColumnIds: [...keyColumnIds],
      mode,
      action: defaultAction,
      flagColumnName: defaultAction === 'flag_only' || overrides.size > 0 ? flagColumnName : undefined,
      groupOverrides: overrides.size > 0 ? [...overrides.entries()].map(([groupKey, action]) => ({ groupKey, action })) : undefined,
      keepBy: usesKeepBy ? keepByCriterion : undefined,
      columnRules: columnRules.length > 0 ? columnRules : undefined,
      cellOverrides: cellOverrideList.length > 0 ? cellOverrideList : undefined,
      countColumnName: countEnabled && countColumnName.trim() ? countColumnName.trim() : undefined,
    };
    setPipeline(entryId, addStep(pipeline, createOperation('deduplicate', params)));
    onOpenChange(false);
  };

  const exportDuplicates = () => {
    const rows = groups.flatMap((g) => g.rows);
    importTable(cloneTableWithRows(table, `${table.name} (doublons)`, rows));
  };

  /** Archive, dans un nouvel onglet, les lignes que les actions actuelles supprimeraient (même résolution que l'opération). */
  const exportDropped = () => {
    const columnIds = table.columns.map((c) => c.id);
    const rows = groups.flatMap((g) => {
      const res = resolveGroup(g, resolvedAction(g.key), columnIds, { keepBy: keepByCriterion, columnRules, cellOverrides: cellOverrideList });
      const dropped = new Set(res.droppedRowIds);
      return g.rows.filter((r) => dropped.has(r.id));
    });
    importTable(cloneTableWithRows(table, `${table.name} (lignes supprimées)`, rows));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>Doublons</DialogTitle>
        </DialogHeader>

        <div className="mb-3 space-y-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-text-muted">Colonnes-clés</label>
            <div className="flex flex-wrap gap-2">
              {table.columns.map((c) => (
                <label key={c.id} className="flex items-center gap-1 rounded border border-border px-1.5 py-0.5 text-[12px]">
                  <Checkbox checked={keyColumnIds.has(c.id)} onChange={() => toggleKeyColumn(c.id)} />
                  <span className="cell-value">{c.name}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-4 text-[12.5px]">
            <span className="text-text-muted">Comparaison :</span>
            <label className="flex items-center gap-1">
              <input type="radio" checked={mode === 'exact'} onChange={() => setMode('exact')} /> Exacte
            </label>
            <label className="flex items-center gap-1">
              <input type="radio" checked={mode === 'normalized'} onChange={() => setMode('normalized')} /> Normalisée (casse, accents, espaces)
            </label>
          </div>
        </div>

        {keyColumnIds.size === 0 ? (
          <p className="py-6 text-center text-[12.5px] text-text-faint">Choisissez au moins une colonne-clé pour détecter les doublons.</p>
        ) : groupsLoading && groups.length === 0 ? (
          <p className="py-6 text-center text-[12.5px] text-text-faint">Calcul des groupes en cours…</p>
        ) : groups.length === 0 ? (
          <p className="py-6 text-center text-[12.5px] text-text-faint">Aucun doublon détecté sur ces colonnes.</p>
        ) : (
          <>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface-alt px-2.5 py-2">
              <div className="flex flex-wrap items-center gap-3 text-[12px]">
                <span className="text-text-muted">Action par défaut :</span>
                {(Object.keys(ACTION_LABEL) as DedupAction[]).map((a) => (
                  <label key={a} className="flex items-center gap-1">
                    <input type="radio" checked={defaultAction === a} onChange={() => setDefaultAction(a)} />
                    {ACTION_LABEL[a]}
                  </label>
                ))}
              </div>
              {defaultAction === 'flag_only' && (
                <Input className="h-7 w-40" value={flagColumnName} onChange={(e) => setFlagColumnName(e.target.value)} placeholder="_doublon" />
              )}
            </div>

            {usesKeepBy && (
              <div className="mb-2 flex flex-wrap items-center gap-2 rounded-md border border-border px-2.5 py-2 text-[12px]">
                <span className="text-text-muted">Garder la ligne dont</span>
                <select
                  className="h-7 rounded border border-border bg-surface px-1"
                  value={keepBy.columnId}
                  onChange={(e) => setKeepBy((k) => ({ ...k, columnId: e.target.value }))}
                >
                  <option value="">choisir une colonne…</option>
                  {table.columns.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <select
                  className="h-7 rounded border border-border bg-surface px-1"
                  value={`${keepBy.valueType}:${keepBy.direction}`}
                  onChange={(e) => {
                    const [valueType, direction] = e.target.value.split(':') as [KeepByCriterion['valueType'], KeepByCriterion['direction']];
                    setKeepBy((k) => ({ ...k, valueType, direction }));
                  }}
                >
                  <option value="date:max">est la date la plus récente</option>
                  <option value="date:min">est la date la plus ancienne</option>
                  <option value="number:max">est le plus grand nombre</option>
                  <option value="number:min">est le plus petit nombre</option>
                </select>
                {keepByMissing && <span className="text-destructive">Choisissez la colonne du critère.</span>}
              </div>
            )}

            <div className="mb-2">
              <MergeRulesPanel
                columns={table.columns}
                columnIds={differingColumnIds}
                rules={rules}
                distinctValues={(id) => distinctGroupValues(groups, id)}
                onChange={setRule}
                onResetSuggestions={resetRules}
              />
            </div>

            <label className="mb-2 flex items-center gap-2 text-[12px]">
              <Checkbox checked={countEnabled} onChange={() => setCountEnabled((v) => !v)} />
              Ajouter une colonne avec le nombre de doublons de chaque ligne
              {countEnabled && <Input className="h-7 w-40" value={countColumnName} onChange={(e) => setCountColumnName(e.target.value)} />}
            </label>

            <p className="mb-2 text-[12.5px] font-medium text-destructive">
              {groups.length} groupe(s) de doublons, {totalDuplicateRows} lignes concernées sur {table.rows.length} — {estimatedRemoved} ligne(s) seraient
              supprimées avec les actions actuelles. Cliquez une cellule en rouge pour garder cette valeur dans le groupe.
              {groupsLoading && <span className="ml-2 font-normal text-text-faint">(recalcul en cours…)</span>}
            </p>

            <div className="max-h-[40vh] space-y-2 overflow-y-auto pr-1">
              {groups.slice(0, visibleCount).map((group, i) => (
                <DuplicateGroupBlock
                  key={group.key}
                  index={i}
                  group={group}
                  columns={table.columns}
                  resolvedAction={resolvedAction(group.key)}
                  overrideValue={overrides.get(group.key) ?? 'default'}
                  onOverrideChange={(value) => setOverride(group.key, value)}
                  keepBy={keepByCriterion}
                  columnRules={columnRules}
                  cellOverrides={cellOverrideList.filter((o) => o.groupKey === group.key)}
                  onCellPick={(columnId, value) => pickCell(group.key, columnId, value)}
                />
              ))}
              {groups.length > visibleCount && (
                <Button variant="ghost" size="sm" onClick={() => setVisibleCount((v) => v + PAGE_SIZE)}>
                  Afficher {Math.min(PAGE_SIZE, groups.length - visibleCount)} groupe(s) de plus ({groups.length - visibleCount} restants)
                </Button>
              )}
            </div>
          </>
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Annuler
          </Button>
          {groups.length > 0 && (
            <Button variant="outline" onClick={exportDuplicates}>
              Exporter les doublons
            </Button>
          )}
          {estimatedRemoved > 0 && (
            <Button variant="outline" onClick={exportDropped} title="Ouvre dans un nouvel onglet les lignes qui seront supprimées, pour garder une trace">
              Archiver les lignes supprimées
            </Button>
          )}
          <Button disabled={groups.length === 0 || keepByMissing} onClick={apply}>
            Appliquer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
