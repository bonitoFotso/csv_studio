import * as React from 'react';
import { Plus, X } from 'lucide-react';
import type { ColumnId, Table as EngineTable } from '@csv-studio/core/engine/types.ts';
import { compileSplitPattern, splitValue, type SplitColumnParams } from '@csv-studio/core/engine/operations/splitColumn.ts';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Input } from '@/components/ui/input.tsx';
import { Checkbox } from '@/components/ui/checkbox.tsx';
import { ColumnSelect, Field } from '@/components/transform/fields.tsx';
import { selectClass } from '@/components/transform/fieldUtils.ts';

export function SplitColumnDialog({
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
  onConfirm: (params: SplitColumnParams) => void;
}) {
  const [columnId, setColumnId] = React.useState<ColumnId | ''>('');
  const [mode, setMode] = React.useState<SplitColumnParams['mode']>('separator');
  const [separator, setSeparator] = React.useState(',');
  const [pattern, setPattern] = React.useState('');
  const [names, setNames] = React.useState<string[]>(['', '']);
  // Tant que l'utilisateur n'a pas renommé les nouvelles colonnes, leurs noms suivent la colonne choisie.
  const [namesTouched, setNamesTouched] = React.useState(false);
  const [keepOriginal, setKeepOriginal] = React.useState(true);
  const [trim, setTrim] = React.useState(true);

  React.useEffect(() => {
    if (!open) return;
    const first = initialColumnIds[0] ?? '';
    const name = table.columns.find((c) => c.id === first)?.name ?? 'partie';
    setColumnId(first);
    setMode('separator');
    setSeparator(',');
    setPattern('');
    setNames([`${name} 1`, `${name} 2`]);
    setNamesTouched(false);
    setKeepOriginal(true);
    setTrim(true);
  }, [open, initialColumnIds, table.columns]);

  let patternError: string | null = null;
  let re: RegExp | undefined;
  if (mode === 'pattern' && pattern) {
    try {
      re = compileSplitPattern(pattern);
    } catch (e) {
      patternError = (e as Error).message;
    }
  }

  const cleanNames = names.map((n) => n.trim());
  const valid =
    columnId !== '' &&
    cleanNames.length > 0 &&
    cleanNames.every((n) => n !== '') &&
    (mode === 'separator' ? separator !== '' : pattern !== '' && !patternError);

  const samples = columnId
    ? table.rows
        .map((r) => r.cells[columnId] ?? '')
        .filter((v) => v !== '')
        .slice(0, 4)
    : [];

  const submit = () => {
    if (!valid || columnId === '') return;
    onConfirm({ columnId, mode, separator: mode === 'separator' ? separator : undefined, pattern: mode === 'pattern' ? pattern : undefined, names: cleanNames, keepOriginal, trim });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Découper une colonne</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <Field label="Colonne à découper">
            <ColumnSelect
              columns={table.columns}
              value={columnId}
              onChange={(id) => {
                setColumnId(id);
                if (namesTouched) return;
                const name = table.columns.find((c) => c.id === id)?.name ?? 'partie';
                setNames((prev) => prev.map((_, i) => `${name} ${i + 1}`));
              }}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Découper sur">
              <select className={selectClass} value={mode} onChange={(e) => setMode(e.target.value as SplitColumnParams['mode'])}>
                <option value="separator">un séparateur</option>
                <option value="pattern">un motif (expression régulière)</option>
              </select>
            </Field>
            {mode === 'separator' ? (
              <Field label="Séparateur" hint="La dernière colonne garde tout le reste.">
                <Input value={separator} onChange={(e) => setSeparator(e.target.value)} placeholder=", ; - espace…" />
              </Field>
            ) : (
              <Field label="Motif" hint={patternError ?? 'Un groupe ( ) par nouvelle colonne.'}>
                <Input value={pattern} onChange={(e) => setPattern(e.target.value)} placeholder="(\w+) (\w+)" className="cell-value" />
              </Field>
            )}
          </div>
          <Field label="Nouvelles colonnes">
            <div className="space-y-1.5">
              {names.map((n, i) => (
                <div key={i} className="flex gap-1.5">
                  <Input
                    value={n}
                    onChange={(e) => {
                      setNamesTouched(true);
                      setNames(names.map((x, j) => (j === i ? e.target.value : x)));
                    }}
                  />
                  <Button variant="ghost" size="sm" disabled={names.length === 1} onClick={() => setNames(names.filter((_, j) => j !== i))} aria-label="Retirer">
                    <X size={13} />
                  </Button>
                </div>
              ))}
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const base = table.columns.find((c) => c.id === columnId)?.name ?? 'partie';
                  setNames([...names, `${base} ${names.length + 1}`]);
                }}
              >
                <Plus size={13} /> Ajouter une colonne
              </Button>
            </div>
          </Field>
          <div className="flex gap-4 text-[12.5px]">
            <label className="flex items-center gap-2">
              <Checkbox checked={keepOriginal} onChange={(e) => setKeepOriginal(e.target.checked)} /> Garder la colonne d'origine
            </label>
            <label className="flex items-center gap-2">
              <Checkbox checked={trim} onChange={(e) => setTrim(e.target.checked)} /> Enlever les espaces autour
            </label>
          </div>
          {valid && samples.length > 0 && (
            <div className="overflow-x-auto rounded-md border border-border">
              <table className="w-full text-[11.5px]">
                <thead className="bg-surface-alt text-text-muted">
                  <tr>
                    <th className="px-2 py-1 text-left font-medium">Valeur</th>
                    {cleanNames.map((n, i) => (
                      <th key={i} className="px-2 py-1 text-left font-medium">
                        {n}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {samples.map((v, i) => {
                    const parts = splitValue(v, { mode, separator, pattern, names: cleanNames, trim }, re);
                    return (
                      <tr key={i} className="border-t border-border">
                        <td className="cell-value px-2 py-1 text-text-muted">{v}</td>
                        {cleanNames.map((_, j) => (
                          <td key={j} className="cell-value px-2 py-1">
                            {parts ? parts[j] : <span className="text-text-faint">—</span>}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Annuler
          </Button>
          <Button disabled={!valid} onClick={submit}>
            Découper
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
