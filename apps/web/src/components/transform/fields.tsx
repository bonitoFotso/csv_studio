import * as React from 'react';
import type { Column, ColumnId } from '@csv-studio/core/engine/types.ts';
import { Checkbox } from '@/components/ui/checkbox.tsx';
import { selectClass } from '@/components/transform/fieldUtils.ts';

// Petits champs partagés par les dialogues du menu « Transformer ».

export function Field({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div>
      <label className="mb-1 block text-xs font-medium text-text-muted">{label}</label>
      {children}
      {hint && <p className="mt-1 text-[11px] text-text-faint">{hint}</p>}
    </div>
  );
}

export function ColumnSelect({
  columns,
  value,
  onChange,
  placeholder = 'Choisir une colonne…',
  exclude,
}: {
  columns: Column[];
  value: ColumnId | '';
  onChange: (id: ColumnId) => void;
  placeholder?: string;
  exclude?: ColumnId[];
}) {
  return (
    <select className={selectClass} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{placeholder}</option>
      {columns
        .filter((c) => !exclude?.includes(c.id) || c.id === value)
        .map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
    </select>
  );
}

export function ColumnChecklist({
  columns,
  selected,
  onChange,
  maxHeight = 'max-h-40',
}: {
  columns: Column[];
  selected: ColumnId[];
  onChange: (ids: ColumnId[]) => void;
  maxHeight?: string;
}) {
  const toggle = (id: ColumnId) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  return (
    <div className={`${maxHeight} overflow-y-auto rounded-md border border-border`}>
      {columns.map((c) => (
        <label key={c.id} className="flex items-center gap-2 border-b border-border px-2 py-1.5 text-[12.5px] last:border-b-0">
          <Checkbox checked={selected.includes(c.id)} onChange={() => toggle(c.id)} />
          <span className="cell-value truncate">{c.name}</span>
        </label>
      ))}
    </div>
  );
}
