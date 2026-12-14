import * as React from 'react';
import type { ColumnId, Table as EngineTable } from '@csv-studio/core/engine/types.ts';
import type { UnpivotParams } from '@csv-studio/core/engine/operations/unpivot.ts';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Input } from '@/components/ui/input.tsx';
import { Checkbox } from '@/components/ui/checkbox.tsx';
import { ColumnChecklist, Field } from '@/components/transform/fields.tsx';

export function UnpivotDialog({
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
  onConfirm: (params: UnpivotParams) => void;
}) {
  const [columnIds, setColumnIds] = React.useState<ColumnId[]>([]);
  const [keyName, setKeyName] = React.useState('Attribut');
  const [valueName, setValueName] = React.useState('Valeur');
  const [dropEmpty, setDropEmpty] = React.useState(true);

  React.useEffect(() => {
    if (!open) return;
    setColumnIds(initialColumnIds);
    setKeyName('Attribut');
    setValueName('Valeur');
    setDropEmpty(true);
  }, [open, initialColumnIds]);

  const valid = columnIds.length > 0 && keyName.trim() !== '' && valueName.trim() !== '' && keyName.trim() !== valueName.trim();
  const estimate = table.rows.length * columnIds.length;

  const submit = () => {
    if (!valid) return;
    onConfirm({ columnIds, keyName: keyName.trim(), valueName: valueName.trim(), dropEmpty });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Colonnes en lignes</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <Field
            label="Colonnes à transformer en lignes"
            hint={columnIds.length > 0 ? `Jusqu'à ${estimate.toLocaleString('fr-FR')} lignes en sortie. Les autres colonnes sont recopiées sur chaque ligne.` : 'Ex. : Janvier, Février, Mars…'}
          >
            <ColumnChecklist columns={table.columns} selected={columnIds} onChange={setColumnIds} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Nom de la colonne « nom »">
              <Input value={keyName} onChange={(e) => setKeyName(e.target.value)} />
            </Field>
            <Field label="Nom de la colonne « valeur »">
              <Input value={valueName} onChange={(e) => setValueName(e.target.value)} />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-[12.5px]">
            <Checkbox checked={dropEmpty} onChange={(e) => setDropEmpty(e.target.checked)} /> Ne pas créer de ligne pour une cellule vide
          </label>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Annuler
          </Button>
          <Button disabled={!valid} onClick={submit}>
            Transformer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
