import type { Column, ColumnId } from '@csv-studio/core/engine/types.ts';

export const selectClass = 'h-8 w-full rounded-md border border-border bg-surface px-2 text-[12.5px]';

/** Colonnes sélectionnées dans la grille encore présentes dans la table — valeur initiale des dialogues. */
export function presentIds(columns: Column[], ids: Iterable<ColumnId>): ColumnId[] {
  const set = new Set(ids);
  return columns.filter((c) => set.has(c.id)).map((c) => c.id);
}
