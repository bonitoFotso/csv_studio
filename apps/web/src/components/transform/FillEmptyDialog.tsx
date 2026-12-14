import * as React from 'react';
import type { ColumnId, Table as EngineTable } from '@csv-studio/core/engine/types.ts';
import type { FillEmptyParams } from '@csv-studio/core/engine/operations/fillEmpty.ts';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Input } from '@/components/ui/input.tsx';
import { ColumnChecklist, ColumnSelect, Field } from '@/components/transform/fields.tsx';
import { selectClass } from '@/components/transform/fieldUtils.ts';

export function FillEmptyDialog({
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
  onConfirm: (params: FillEmptyParams) => void;
}) {
  const [columnIds, setColumnIds] = React.useState<ColumnId[]>([]);
  const [mode, setMode] = React.useState<FillEmptyParams['mode']>('previous');
  const [value, setValue] = React.useState('');
  const [sourceColumnId, setSourceColumnId] = React.useState<ColumnId | ''>('');

  React.useEffect(() => {
    if (!open) return;
    setColumnIds(initialColumnIds);
    setMode('previous');
    setValue('');
    setSourceColumnId('');
  }, [open, initialColumnIds]);

  const emptyCount = React.useMemo(() => {
    let n = 0;
    for (const r of table.rows) for (const id of columnIds) if ((r.cells[id] ?? '').trim() === '') n++;
    return n;
  }, [table.rows, columnIds]);

  const valid = columnIds.length > 0 && (mode !== 'constant' || value !== '') && (mode !== 'column' || sourceColumnId !== '');

  const submit = () => {
    if (!valid) return;
    onConfirm({
      columnIds,
      mode,
      value: mode === 'constant' ? value : undefined,
      sourceColumnId: mode === 'column' && sourceColumnId ? sourceColumnId : undefined,
    });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Remplir les cellules vides</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <Field label="Colonnes à compléter" hint={columnIds.length > 0 ? `${emptyCount} cellule(s) vide(s) actuellement.` : undefined}>
            <ColumnChecklist columns={table.columns} selected={columnIds} onChange={setColumnIds} />
          </Field>
          <Field label="Remplir avec">
            <select className={selectClass} value={mode} onChange={(e) => setMode(e.target.value as FillEmptyParams['mode'])}>
              <option value="previous">la valeur de la ligne du dessus</option>
              <option value="constant">une valeur fixe</option>
              <option value="column">la valeur d'une autre colonne</option>
            </select>
          </Field>
          {mode === 'previous' && (
            <p className="text-[11.5px] text-text-faint">
              Pratique pour les exports Excel à cellules fusionnées. Pensez à trier avant si l'ordre compte.
            </p>
          )}
          {mode === 'constant' && (
            <Field label="Valeur">
              <Input value={value} onChange={(e) => setValue(e.target.value)} placeholder="Non renseigné" autoFocus />
            </Field>
          )}
          {mode === 'column' && (
            <Field label="Colonne source">
              <ColumnSelect columns={table.columns} value={sourceColumnId} onChange={setSourceColumnId} exclude={columnIds} />
            </Field>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Annuler
          </Button>
          <Button disabled={!valid} onClick={submit}>
            Remplir
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
