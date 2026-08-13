import * as React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Input } from '@/components/ui/input.tsx';
import { GroupEditor } from '@/components/filters/GroupEditor.tsx';
import { evaluateGroup } from '@csv-studio/core/engine/filterEngine.ts';
import type { ConditionGroup } from '@csv-studio/core/engine/filterEngine.ts';
import { computeAllProfiles } from '@csv-studio/core/engine/profile.ts';
import type { BalancedRandomAssignParams, BalancedRandomAssignPartition } from '@csv-studio/core/engine/operations/balancedRandomAssign.ts';
import type { ColumnId, Table as EngineTable } from '@csv-studio/core/engine/types.ts';

function emptyGroup(): ConditionGroup {
  return { kind: 'group', operator: 'and', conditions: [] };
}

function generateLabels(prefix: string, count: number): string[] {
  const n = Math.max(0, Math.min(500, Math.floor(count) || 0));
  return Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`);
}

export function AddBalancedRandomDialog({
  open,
  onOpenChange,
  table,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  table: EngineTable;
  onConfirm: (params: BalancedRandomAssignParams) => void;
}) {
  const [targetKind, setTargetKind] = React.useState<'new' | 'existing'>('new');
  const [newColumnName, setNewColumnName] = React.useState('');
  const [existingColumnId, setExistingColumnId] = React.useState<ColumnId>(table.columns[0]?.id ?? '');
  const [prefix, setPrefix] = React.useState('ap');
  const [count, setCount] = React.useState('10');
  const [labelsText, setLabelsText] = React.useState(generateLabels('ap', 10).join(', '));
  const [partitions, setPartitions] = React.useState<BalancedRandomAssignPartition[]>([]);

  React.useEffect(() => {
    if (open) {
      setTargetKind('new');
      setNewColumnName('');
      setExistingColumnId(table.columns[0]?.id ?? '');
      setPrefix('ap');
      setCount('10');
      setLabelsText(generateLabels('ap', 10).join(', '));
      setPartitions([]);
    }
  }, [open, table.columns]);

  const typeByColumn = React.useMemo(() => {
    const profiles = computeAllProfiles(table);
    return new Map(profiles.map((p) => [p.columnId, p.detectedType]));
  }, [table]);

  const regenerateLabels = () => setLabelsText(generateLabels(prefix.trim() || 'ap', Number(count)).join(', '));

  const labels = React.useMemo(
    () =>
      labelsText
        .split(',')
        .map((l) => l.trim())
        .filter(Boolean),
    [labelsText],
  );

  const targetValid = targetKind === 'new' ? newColumnName.trim() !== '' : existingColumnId !== '';
  const canSubmit = targetValid && labels.length > 0;

  const bucketSizes = React.useMemo(() => {
    const remaining = new Set(table.rows.map((r) => r.id));
    const sizes: number[] = [];
    for (const partition of partitions) {
      let n = 0;
      for (const row of table.rows) {
        if (!remaining.has(row.id)) continue;
        if (evaluateGroup(row, partition.root)) {
          n++;
          remaining.delete(row.id);
        }
      }
      sizes.push(n);
    }
    sizes.push(remaining.size);
    return sizes;
  }, [table.rows, partitions]);

  const addPartition = () => setPartitions((prev) => [...prev, { root: emptyGroup() }]);
  const updatePartition = (index: number, root: ConditionGroup) =>
    setPartitions((prev) => prev.map((p, i) => (i === index ? { root } : p)));
  const removePartition = (index: number) => setPartitions((prev) => prev.filter((_, i) => i !== index));

  const submit = () => {
    if (!canSubmit) return;
    const params: BalancedRandomAssignParams = {
      target: targetKind === 'new' ? { kind: 'new', name: newColumnName.trim() } : { kind: 'existing', columnId: existingColumnId },
      labels,
      partitions,
      seed: Math.floor(Math.random() * 2 ** 31),
    };
    onConfirm(params);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Répartition aléatoire équilibrée</DialogTitle>
        </DialogHeader>

        <div className="space-y-3">
          <div className="flex items-center gap-3 text-[12.5px]">
            <label className="flex items-center gap-1">
              <input type="radio" name="bra-target" checked={targetKind === 'new'} onChange={() => setTargetKind('new')} />
              Nouvelle colonne
            </label>
            <label className="flex items-center gap-1">
              <input
                type="radio"
                name="bra-target"
                checked={targetKind === 'existing'}
                onChange={() => setTargetKind('existing')}
                disabled={table.columns.length === 0}
              />
              Colonne existante
            </label>
          </div>
          {targetKind === 'new' ? (
            <Input value={newColumnName} onChange={(e) => setNewColumnName(e.target.value)} placeholder="appelant" autoFocus />
          ) : (
            <select
              value={existingColumnId}
              onChange={(e) => setExistingColumnId(e.target.value)}
              className="h-8 w-full rounded-md border border-border bg-surface px-2 text-[13px]"
            >
              {table.columns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}

          <div className="space-y-2 border-t border-border pt-3">
            <label className="block text-xs font-medium text-text-muted">Étiquettes à répartir équitablement</label>
            <div className="flex items-center gap-2">
              <Input className="w-24" value={prefix} onChange={(e) => setPrefix(e.target.value)} placeholder="préfixe" />
              <span className="text-[12px] text-text-faint">×</span>
              <Input className="w-20" type="number" min={1} value={count} onChange={(e) => setCount(e.target.value)} />
              <Button variant="outline" size="sm" onClick={regenerateLabels}>
                Générer
              </Button>
            </div>
            <textarea
              value={labelsText}
              onChange={(e) => setLabelsText(e.target.value)}
              rows={2}
              placeholder="ap1, ap2, ap3, ..."
              className="w-full rounded-md border border-border bg-surface px-2 py-1.5 text-[12.5px]"
            />
            <p className="text-[11.5px] text-text-faint">{labels.length} étiquette(s) — modifiable librement après génération.</p>
          </div>

          <div className="space-y-2 border-t border-border pt-3">
            <label className="block text-xs font-medium text-text-muted">
              Lots (facultatif) — la première condition qui correspond gagne ; le reste des lignes forme un dernier lot automatique
            </label>
            {partitions.map((partition, i) => (
              <div key={i} className="space-y-1 rounded-md border border-border p-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11.5px] font-medium text-text-muted">
                    Lot {i + 1} — {bucketSizes[i] ?? 0} ligne(s)
                  </span>
                  <Button variant="ghost" size="icon" onClick={() => removePartition(i)} title="Supprimer ce lot">
                    <Trash2 size={12} />
                  </Button>
                </div>
                <GroupEditor group={partition.root} columns={table.columns} typeByColumn={typeByColumn} onChange={(next) => updatePartition(i, next)} />
              </div>
            ))}
            <p className="text-[11.5px] text-text-faint">
              Lot restant ({partitions.length > 0 ? 'lignes hors conditions ci-dessus' : 'toutes les lignes'}) —{' '}
              {bucketSizes[partitions.length] ?? table.rows.length} ligne(s)
            </p>
            <Button variant="ghost" size="sm" onClick={addPartition}>
              <Plus size={12} /> Ajouter un lot
            </Button>
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Annuler
          </Button>
          <Button disabled={!canSubmit} onClick={submit}>
            Ajouter
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
