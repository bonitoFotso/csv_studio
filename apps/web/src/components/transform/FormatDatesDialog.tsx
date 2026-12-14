import * as React from 'react';
import type { ColumnId, Table as EngineTable } from '@csv-studio/core/engine/types.ts';
import type { FormatDatesParams } from '@csv-studio/core/engine/operations/formatDates.ts';
import { formatDateParts, parseDatePartsWithOrder } from '@csv-studio/core/engine/dateParse.ts';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Input } from '@/components/ui/input.tsx';
import { ColumnChecklist, Field } from '@/components/transform/fields.tsx';
import { selectClass } from '@/components/transform/fieldUtils.ts';

const PRESETS = ['DD/MM/YYYY', 'YYYY-MM-DD', 'DD-MM-YYYY', 'DD.MM.YYYY', 'D MMMM YYYY', 'MM/DD/YYYY'];
const CUSTOM = '__custom__';

export function FormatDatesDialog({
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
  onConfirm: (params: FormatDatesParams) => void;
}) {
  const [columnIds, setColumnIds] = React.useState<ColumnId[]>([]);
  const [preset, setPreset] = React.useState(PRESETS[1]);
  const [custom, setCustom] = React.useState('');
  const [sourceOrder, setSourceOrder] = React.useState<FormatDatesParams['sourceOrder']>('dmy');

  React.useEffect(() => {
    if (!open) return;
    setColumnIds(initialColumnIds);
    setPreset(PRESETS[1]);
    setCustom('');
    setSourceOrder('dmy');
  }, [open, initialColumnIds]);

  const pattern = preset === CUSTOM ? custom : preset;

  const preview = React.useMemo(() => {
    const out: Array<{ from: string; to: string | null }> = [];
    for (const r of table.rows) {
      for (const id of columnIds) {
        const v = r.cells[id] ?? '';
        if (v.trim() === '') continue;
        const parts = parseDatePartsWithOrder(v, sourceOrder);
        out.push({ from: v, to: parts && pattern.trim() ? formatDateParts(parts, pattern) : null });
        if (out.length >= 4) return out;
      }
    }
    return out;
  }, [table.rows, columnIds, sourceOrder, pattern]);

  const valid = columnIds.length > 0 && pattern.trim() !== '';

  const submit = () => {
    if (!valid) return;
    onConfirm({ columnIds, pattern, sourceOrder });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Convertir des dates</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <Field label="Colonnes de dates">
            <ColumnChecklist columns={table.columns} selected={columnIds} onChange={setColumnIds} />
          </Field>
          <Field label="Les dates sont écrites" hint="Les dates AAAA-MM-JJ sont reconnues dans les deux cas.">
            <select className={selectClass} value={sourceOrder} onChange={(e) => setSourceOrder(e.target.value as FormatDatesParams['sourceOrder'])}>
              <option value="dmy">jour / mois / année (JJ/MM/AAAA)</option>
              <option value="mdy">mois / jour / année (format américain)</option>
            </select>
          </Field>
          <Field label="Nouveau format">
            <select className={selectClass} value={preset} onChange={(e) => setPreset(e.target.value)}>
              {PRESETS.map((p) => (
                <option key={p} value={p}>
                  {p} — {formatDateParts({ year: 2026, month: 3, day: 5 }, p)}
                </option>
              ))}
              <option value={CUSTOM}>Personnalisé…</option>
            </select>
          </Field>
          {preset === CUSTOM && (
            <Field label="Gabarit" hint="YYYY année, YY année courte, MMMM mois en lettres, MMM abrégé, MM mois, M, DD jour, D.">
              <Input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="D MMMM YYYY" className="cell-value" autoFocus />
            </Field>
          )}
          {preview.length > 0 && (
            <div className="rounded-md border border-border text-[11.5px]">
              {preview.map((p, i) => (
                <div key={i} className="flex gap-2 border-b border-border px-2 py-1 last:border-b-0">
                  <span className="cell-value w-1/2 truncate text-text-muted">{p.from}</span>
                  <span className="cell-value">{p.to ?? <span className="text-text-faint">non reconnue, inchangée</span>}</span>
                </div>
              ))}
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Annuler
          </Button>
          <Button disabled={!valid} onClick={submit}>
            Convertir
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
