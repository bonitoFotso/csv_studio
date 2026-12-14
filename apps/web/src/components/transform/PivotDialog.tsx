import * as React from 'react';
import type { ColumnId, Table as EngineTable } from '@csv-studio/core/engine/types.ts';
import { MAX_PIVOT_COLUMNS, type PivotParams } from '@csv-studio/core/engine/operations/pivot.ts';
import type { AggFn } from '@csv-studio/core/engine/operations/summarize.ts';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog.tsx';
import { Button } from '@/components/ui/button.tsx';
import { ColumnChecklist, ColumnSelect, Field } from '@/components/transform/fields.tsx';
import { selectClass } from '@/components/transform/fieldUtils.ts';

const FNS: { fn: AggFn; label: string }[] = [
  { fn: 'sum', label: 'Somme' },
  { fn: 'count', label: 'Nombre de lignes' },
  { fn: 'avg', label: 'Moyenne' },
  { fn: 'min', label: 'Minimum' },
  { fn: 'max', label: 'Maximum' },
  { fn: 'first', label: 'Première valeur' },
  { fn: 'concat', label: 'Liste des valeurs' },
  { fn: 'countDistinct', label: 'Nombre de valeurs distinctes' },
];

export function PivotDialog({
  open,
  onOpenChange,
  table,
  initialColumnIds,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  table: EngineTable;
  initialColumnIds: ColumnId[];
  onConfirm: (params: PivotParams) => void;
}) {
  const [rowKeys, setRowKeys] = React.useState<ColumnId[]>([]);
  const [pivotColumnId, setPivotColumnId] = React.useState<ColumnId | ''>('');
  const [valueColumnId, setValueColumnId] = React.useState<ColumnId | ''>('');
  const [fn, setFn] = React.useState<AggFn>('sum');

  React.useEffect(() => {
    if (!open) return;
    setRowKeys(initialColumnIds.slice(0, 1));
    setPivotColumnId(initialColumnIds[1] ?? '');
    setValueColumnId(initialColumnIds[2] ?? '');
    setFn('sum');
  }, [open, initialColumnIds]);

  const distinct = React.useMemo(() => {
    if (!pivotColumnId) return 0;
    const set = new Set<string>();
    for (const r of table.rows) {
      set.add(r.cells[pivotColumnId] ?? '');
      if (set.size > MAX_PIVOT_COLUMNS) break;
    }
    return set.size;
  }, [table.rows, pivotColumnId]);

  const tooMany = distinct > MAX_PIVOT_COLUMNS;
  const valid = rowKeys.length > 0 && pivotColumnId !== '' && !rowKeys.includes(pivotColumnId) && (fn === 'count' || valueColumnId !== '') && !tooMany;

  const submit = () => {
    if (!valid || pivotColumnId === '') return;
    onConfirm({ rowKeyColumnIds: rowKeys, pivotColumnId, valueColumnId: fn === 'count' ? undefined : valueColumnId || undefined, fn });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Tableau croisé</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <Field label="Une ligne par valeur de">
            <ColumnChecklist columns={table.columns.filter((c) => c.id !== pivotColumnId)} selected={rowKeys} onChange={setRowKeys} maxHeight="max-h-32" />
          </Field>
          <Field
            label="Une colonne par valeur de"
            hint={pivotColumnId ? (tooMany ? `Plus de ${MAX_PIVOT_COLUMNS} valeurs distinctes : trop de colonnes.` : `${distinct} colonne(s) seront créées.`) : undefined}
          >
            <ColumnSelect columns={table.columns} value={pivotColumnId} onChange={setPivotColumnId} exclude={rowKeys} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Calcul">
              <select className={selectClass} value={fn} onChange={(e) => setFn(e.target.value as AggFn)}>
                {FNS.map((f) => (
                  <option key={f.fn} value={f.fn}>
                    {f.label}
                  </option>
                ))}
              </select>
            </Field>
            {fn !== 'count' && (
              <Field label="Sur la colonne">
                <ColumnSelect columns={table.columns} value={valueColumnId} onChange={setValueColumnId} />
              </Field>
            )}
          </div>
          <p className="text-[11.5px] text-text-faint">Les autres colonnes disparaissent du résultat. Une case sans donnée reste vide.</p>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Annuler
          </Button>
          <Button disabled={!valid} onClick={submit}>
            Créer le tableau
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
