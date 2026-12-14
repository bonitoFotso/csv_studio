import * as React from 'react';
import { ChevronDown, Wand2 } from 'lucide-react';
import { addStep, createOperation } from '@csv-studio/core/engine/pipeline.ts';
import type { ColumnId, OperationType, Pipeline, Table as EngineTable } from '@csv-studio/core/engine/types.ts';
import { useWorkspace } from '@/state/workspace.tsx';
import { Button } from '@/components/ui/button.tsx';
import { presentIds } from '@/components/transform/fieldUtils.ts';
import { SplitColumnDialog } from '@/components/transform/SplitColumnDialog.tsx';
import { FillEmptyDialog } from '@/components/transform/FillEmptyDialog.tsx';
import { FormatDatesDialog } from '@/components/transform/FormatDatesDialog.tsx';
import { FindReplaceDialog } from '@/components/transform/FindReplaceDialog.tsx';
import { PivotDialog } from '@/components/transform/PivotDialog.tsx';
import { UnpivotDialog } from '@/components/transform/UnpivotDialog.tsx';
import { ValidateRowsDialog } from '@/components/transform/ValidateRowsDialog.tsx';

type Kind = 'find_replace' | 'split_column' | 'fill_empty' | 'format_dates' | 'pivot' | 'unpivot' | 'validate_rows';

const MENU_ITEMS: ({ type: Kind; label: string } | 'sep')[] = [
  { type: 'find_replace', label: 'Rechercher / remplacer' },
  { type: 'split_column', label: 'Découper une colonne' },
  { type: 'fill_empty', label: 'Remplir les cellules vides' },
  { type: 'format_dates', label: 'Convertir des dates' },
  'sep',
  { type: 'pivot', label: 'Tableau croisé' },
  { type: 'unpivot', label: 'Colonnes en lignes' },
  'sep',
  { type: 'validate_rows', label: 'Contrôler les lignes (règles)' },
];

/**
 * Menu des transformations qui agissent sur des colonnes existantes. Les colonnes sélectionnées
 * dans la grille pré-remplissent chaque dialogue.
 */
export function TransformMenu({
  entryId,
  table,
  pipeline,
  selectedColumnIds,
}: {
  entryId: string;
  table: EngineTable;
  pipeline: Pipeline;
  selectedColumnIds: Set<ColumnId>;
}) {
  const { setPipeline } = useWorkspace();
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [active, setActive] = React.useState<Kind | null>(null);
  const [initialIds, setInitialIds] = React.useState<ColumnId[]>([]);
  const containerRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!menuOpen) return;
    const onClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    window.addEventListener('mousedown', onClick);
    return () => window.removeEventListener('mousedown', onClick);
  }, [menuOpen]);

  const append = <P,>(type: OperationType, params: P) => setPipeline(entryId, addStep(pipeline, createOperation(type, params)));
  const common = (kind: Kind) => ({
    open: active === kind,
    onOpenChange: (o: boolean) => !o && setActive(null),
    table,
    initialColumnIds: initialIds,
  });

  return (
    <div ref={containerRef} className="relative">
      <Button variant="outline" size="sm" onClick={() => setMenuOpen((v) => !v)}>
        <Wand2 size={13} /> Transformer <ChevronDown size={12} />
      </Button>
      {menuOpen && (
        <div className="absolute left-0 top-full z-20 mt-1 w-60 rounded-md border border-border bg-surface py-1 shadow-lg">
          {MENU_ITEMS.map((item, i) =>
            item === 'sep' ? (
              <div key={`sep${i}`} className="my-1 h-px bg-border" />
            ) : (
              <button
                key={item.type}
                className="block w-full px-3 py-1.5 text-left text-[12.5px] text-text hover:bg-surface-alt"
                onClick={() => {
                  setInitialIds(presentIds(table.columns, selectedColumnIds));
                  setActive(item.type);
                  setMenuOpen(false);
                }}
              >
                {item.label}
              </button>
            ),
          )}
        </div>
      )}

      <FindReplaceDialog {...common('find_replace')} onConfirm={(p) => append('find_replace', p)} />
      <SplitColumnDialog {...common('split_column')} onConfirm={(p) => append('split_column', p)} />
      <FillEmptyDialog {...common('fill_empty')} onConfirm={(p) => append('fill_empty', p)} />
      <FormatDatesDialog {...common('format_dates')} onConfirm={(p) => append('format_dates', p)} />
      <PivotDialog {...common('pivot')} onConfirm={(p) => append('pivot', p)} />
      <UnpivotDialog {...common('unpivot')} onConfirm={(p) => append('unpivot', p)} />
      <ValidateRowsDialog {...common('validate_rows')} onConfirm={(p) => append('validate_rows', p)} />
    </div>
  );
}
