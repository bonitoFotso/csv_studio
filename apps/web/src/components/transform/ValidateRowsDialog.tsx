import * as React from 'react';
import { Plus, X } from 'lucide-react';
import type { ColumnId, Table as EngineTable } from '@csv-studio/core/engine/types.ts';
import { defaultRuleMessage, type ValidateRowsParams, type ValidationRule, type ValidationRuleKind } from '@csv-studio/core/engine/operations/validateRows.ts';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Input } from '@/components/ui/input.tsx';
import { ColumnSelect, Field } from '@/components/transform/fields.tsx';
import { selectClass } from '@/components/transform/fieldUtils.ts';

const KINDS: { kind: ValidationRuleKind; label: string }[] = [
  { kind: 'required', label: 'Obligatoire' },
  { kind: 'length', label: 'Nombre de caractères' },
  { kind: 'integer', label: 'Entier' },
  { kind: 'number', label: 'Nombre' },
  { kind: 'date', label: 'Date' },
  { kind: 'one_of', label: 'Liste de valeurs' },
  { kind: 'pattern', label: 'Motif (expression régulière)' },
  { kind: 'unique', label: 'Sans doublon' },
];

/** Brouillon éditable : tous les champs en texte, convertis à la validation. */
interface DraftRule {
  key: number;
  columnId: ColumnId | '';
  kind: ValidationRuleKind;
  min: string;
  max: string;
  pattern: string;
  values: string;
  message: string;
}

let nextKey = 0;
const emptyRule = (columnId: ColumnId | ''): DraftRule => ({ key: nextKey++, columnId, kind: 'required', min: '', max: '', pattern: '', values: '', message: '' });

const optNum = (s: string): number | undefined => {
  if (s.trim() === '') return undefined;
  const n = Number(s.replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
};

/** Convertit un brouillon en règle moteur ; `string` = message d'erreur à afficher. */
function toRule(d: DraftRule): ValidationRule | string {
  if (!d.columnId) return 'Choisissez une colonne.';
  const message = d.message.trim() || undefined;
  const columnId = d.columnId;
  switch (d.kind) {
    case 'required':
    case 'date':
    case 'unique':
      return { kind: d.kind, columnId, message };
    case 'length':
    case 'integer':
    case 'number': {
      const min = optNum(d.min);
      const max = optNum(d.max);
      if (Number.isNaN(min) || Number.isNaN(max)) return 'Minimum / maximum : nombre attendu.';
      if (d.kind === 'length' && min === undefined && max === undefined) return 'Indiquez un minimum ou un maximum.';
      if (min !== undefined && max !== undefined && min > max) return 'Le minimum dépasse le maximum.';
      return { kind: d.kind, columnId, min, max, message };
    }
    case 'one_of': {
      const values = d.values
        .split(/[\n;]/)
        .map((v) => v.trim())
        .filter((v) => v !== '');
      if (values.length === 0) return 'Indiquez au moins une valeur.';
      return { kind: 'one_of', columnId, values, message };
    }
    case 'pattern':
      if (!d.pattern) return 'Indiquez un motif.';
      try {
        new RegExp(d.pattern, 'u');
      } catch {
        return 'Motif invalide.';
      }
      return { kind: 'pattern', columnId, pattern: d.pattern, message };
  }
}

export function ValidateRowsDialog({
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
  onConfirm: (params: ValidateRowsParams) => void;
}) {
  const [rules, setRules] = React.useState<DraftRule[]>([]);
  const [columnName, setColumnName] = React.useState('Contrôle');

  React.useEffect(() => {
    if (!open) return;
    setRules(initialColumnIds.length > 0 ? initialColumnIds.map((id) => emptyRule(id)) : [emptyRule('')]);
    setColumnName('Contrôle');
  }, [open, initialColumnIds]);

  const update = (key: number, patch: Partial<DraftRule>) => setRules((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const converted = rules.map(toRule);
  const valid = rules.length > 0 && converted.every((r) => typeof r !== 'string') && columnName.trim() !== '';

  const submit = () => {
    if (!valid) return;
    onConfirm({ rules: converted as ValidationRule[], columnName: columnName.trim() });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Contrôler les lignes</DialogTitle>
        </DialogHeader>
        <p className="text-[12px] text-text-muted">
          Ajoute une colonne qui liste les règles non respectées par chaque ligne. Les lignes en faute sont surlignées ; aucune donnée n'est
          modifiée. Une cellule vide n'est contrôlée que par la règle « Obligatoire ».
        </p>
        <div className="max-h-[50vh] space-y-2 overflow-y-auto pr-1">
          {rules.map((d, i) => {
            const result = converted[i];
            return (
              <div key={d.key} className="space-y-1.5 rounded-md border border-border p-2">
                <div className="flex gap-1.5">
                  <ColumnSelect columns={table.columns} value={d.columnId} onChange={(columnId) => update(d.key, { columnId })} />
                  <select className={selectClass} value={d.kind} onChange={(e) => update(d.key, { kind: e.target.value as ValidationRuleKind })}>
                    {KINDS.map((k) => (
                      <option key={k.kind} value={k.kind}>
                        {k.label}
                      </option>
                    ))}
                  </select>
                  <Button variant="ghost" size="sm" disabled={rules.length === 1} onClick={() => setRules(rules.filter((r) => r.key !== d.key))} aria-label="Retirer la règle">
                    <X size={13} />
                  </Button>
                </div>
                {(d.kind === 'length' || d.kind === 'integer' || d.kind === 'number') && (
                  <div className="grid grid-cols-2 gap-1.5">
                    <Input value={d.min} onChange={(e) => update(d.key, { min: e.target.value })} placeholder="minimum (facultatif)" />
                    <Input value={d.max} onChange={(e) => update(d.key, { max: e.target.value })} placeholder="maximum (facultatif)" />
                  </div>
                )}
                {d.kind === 'one_of' && (
                  <Input value={d.values} onChange={(e) => update(d.key, { values: e.target.value })} placeholder="valeurs séparées par ; (ex. actif ; inactif)" />
                )}
                {d.kind === 'pattern' && (
                  <Input value={d.pattern} onChange={(e) => update(d.key, { pattern: e.target.value })} placeholder="6\d{8}" className="cell-value" />
                )}
                <Input
                  value={d.message}
                  onChange={(e) => update(d.key, { message: e.target.value })}
                  placeholder={typeof result === 'string' ? 'Message (facultatif)' : `Message (défaut : ${defaultRuleMessage(result)})`}
                />
                {typeof result === 'string' && <p className="text-[11px] text-destructive">{result}</p>}
              </div>
            );
          })}
          <Button variant="outline" size="sm" onClick={() => setRules([...rules, emptyRule('')])}>
            <Plus size={13} /> Ajouter une règle
          </Button>
        </div>
        <Field label="Nom de la colonne de contrôle">
          <Input value={columnName} onChange={(e) => setColumnName(e.target.value)} />
        </Field>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Annuler
          </Button>
          <Button disabled={!valid} onClick={submit}>
            Contrôler
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
