import * as React from 'react';
import { Trash2 } from 'lucide-react';
import { addStep, createOperation } from '@csv-studio/core/engine/pipeline.ts';
import type { Pipeline, RowId, Table as EngineTable } from '@csv-studio/core/engine/types.ts';
import type { DeleteRowsParams } from '@csv-studio/core/engine/operations/deleteRows.ts';
import { useWorkspace } from '@/state/workspace.tsx';
import { Button } from '@/components/ui/button.tsx';
import { ConfirmDialog } from '@/components/ui/confirm-dialog.tsx';

export interface RowToolbarProps {
  entryId: string;
  table: EngineTable;
  pipeline: Pipeline;
  selectedRowIds: Set<RowId>;
  onClearSelection: () => void;
}

export function RowToolbar({ entryId, table, pipeline, selectedRowIds, onClearSelection }: RowToolbarProps) {
  const { setPipeline } = useWorkspace();
  const [deleteOpen, setDeleteOpen] = React.useState(false);

  // Un `Set` des identifiants de la table plutôt que `table.rows.some(...)` par ligne sélectionnée :
  // avec « Tout sélectionner » sur 100 000 lignes, ce dernier ferait ~10¹⁰ comparaisons à chaque rendu.
  const selectedIds = React.useMemo(() => {
    const tableRowIds = new Set(table.rows.map((r) => r.id));
    return [...selectedRowIds].filter((id) => tableRowIds.has(id));
  }, [table.rows, selectedRowIds]);
  const count = selectedIds.length;

  if (count === 0) return null;

  const applyDelete = () => {
    const operation = createOperation<DeleteRowsParams>('delete_rows', { rowIds: selectedIds });
    setPipeline(entryId, addStep(pipeline, operation));
    onClearSelection();
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="cell-value mr-1 text-[11.5px] text-text-muted">
        {count} ligne{count > 1 ? 's' : ''} sélectionnée{count > 1 ? 's' : ''}
      </span>
      <Button variant="destructive" size="sm" onClick={() => setDeleteOpen(true)}>
        <Trash2 size={13} /> Supprimer
      </Button>
      <Button variant="ghost" size="sm" onClick={onClearSelection}>
        Désélectionner
      </Button>

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={`Supprimer ${count} ligne${count > 1 ? 's' : ''} ?`}
        description={`${count} ligne${count > 1 ? 's seront supprimées' : ' sera supprimée'} de la table. Les colonnes ne sont pas affectées.`}
        confirmLabel="Supprimer"
        onConfirm={applyDelete}
      />
    </div>
  );
}
