import * as React from 'react';
import { computeColumnProfile, type DetectedType } from '@csv-studio/core/engine/profile.ts';
import type { SortDirection, SortValueType } from '@csv-studio/core/engine/operations/sortRows.ts';
import type { Table as EngineTable } from '@csv-studio/core/engine/types.ts';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog.tsx';
import { Button } from '@/components/ui/button.tsx';

const AUTO_TYPE_LABEL: Record<DetectedType, string> = {
  empty: 'vide',
  integer: 'numérique',
  decimal: 'numérique',
  date: 'date',
  boolean: 'texte',
  text: 'texte',
};

const VALUE_TYPE_OPTIONS: { value: SortValueType; label: string }[] = [
  { value: 'auto', label: 'Automatique (selon le type détecté)' },
  { value: 'text', label: 'Alphabétique' },
  { value: 'numeric', label: 'Numérique' },
  { value: 'date', label: 'Date' },
];

export function SortDialog({
  open,
  onOpenChange,
  table,
  columnId,
  columnName,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  table: EngineTable;
  columnId: string;
  columnName: string;
  onConfirm: (direction: SortDirection, valueType: SortValueType) => void;
}) {
  const [direction, setDirection] = React.useState<SortDirection>('asc');
  const [valueType, setValueType] = React.useState<SortValueType>('auto');

  React.useEffect(() => {
    if (open) {
      setDirection('asc');
      setValueType('auto');
    }
  }, [open, columnId]);

  const detected = open ? computeColumnProfile(table, columnId).detectedType : 'text';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Trier sur « {columnName} »</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 text-[12.5px]">
          <div>
            <span className="mb-1 block text-xs font-medium text-text-muted">Sens</span>
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-1">
                <input type="radio" name="sort-direction" checked={direction === 'asc'} onChange={() => setDirection('asc')} />
                Croissant (A→Z, 0→9)
              </label>
              <label className="flex items-center gap-1">
                <input type="radio" name="sort-direction" checked={direction === 'desc'} onChange={() => setDirection('desc')} />
                Décroissant (Z→A, 9→0)
              </label>
            </div>
          </div>
          <div>
            <span className="mb-1 block text-xs font-medium text-text-muted">
              Type de valeurs {valueType === 'auto' && <span>— détecté : {AUTO_TYPE_LABEL[detected]}</span>}
            </span>
            <div className="space-y-1">
              {VALUE_TYPE_OPTIONS.map((opt) => (
                <label key={opt.value} className="flex items-center gap-1">
                  <input type="radio" name="sort-value-type" checked={valueType === opt.value} onChange={() => setValueType(opt.value)} />
                  {opt.label}
                </label>
              ))}
            </div>
          </div>
          <p className="text-[11px] text-text-faint">Les valeurs vides ou non interprétables dans ce type restent toujours en fin de tableau.</p>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Annuler
          </Button>
          <Button
            onClick={() => {
              onConfirm(direction, valueType);
              onOpenChange(false);
            }}
          >
            Trier
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
