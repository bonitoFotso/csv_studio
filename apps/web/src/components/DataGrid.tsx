import * as React from 'react';
import { GripVertical } from 'lucide-react';
import { flexRender, getCoreRowModel, useReactTable, type ColumnDef } from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { ColumnId, Row, RowId, Table as EngineTable } from '@csv-studio/core/engine/types.ts';
import { Checkbox } from '@/components/ui/checkbox.tsx';
import { cn } from '@/lib/utils.ts';
import { formatForDisplay, type DisplayFormat } from '@/lib/displayFormat.ts';

const ROW_HEIGHT = 28;
const LEADING_COLUMNS = 3; // case à cocher de ligne + numéro de ligne + case à cocher de colonne, avant les colonnes réelles

function Cell({ value, format }: { value: string; format?: DisplayFormat }) {
  if (value === '') {
    return (
      <span className="cell-empty" aria-label="valeur vide">
        vide
      </span>
    );
  }
  const shown = format ? formatForDisplay(value, format) : value;
  if (shown !== value) {
    // Affichage seulement : la donnée (et l'export) gardent la valeur d'origine, visible au survol.
    return (
      <span className="cell-value tabular-nums" title={value}>
        {shown}
      </span>
    );
  }
  return <span className="cell-value">{value}</span>;
}

function EditableCell({
  value,
  format,
  isEditing,
  onStartEdit,
  onCommit,
}: {
  value: string;
  format?: DisplayFormat;
  isEditing: boolean;
  onStartEdit: () => void;
  onCommit: (value: string | null) => void;
}) {
  const [draft, setDraft] = React.useState(value);

  React.useEffect(() => {
    if (isEditing) setDraft(value);
  }, [isEditing, value]);

  if (!isEditing) {
    return (
      <div className="w-full cursor-text" onDoubleClick={onStartEdit} title="Double-cliquer pour modifier">
        <Cell value={value} format={format} />
      </div>
    );
  }

  return (
    <input
      autoFocus
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={() => onCommit(draft)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          onCommit(draft);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          onCommit(null);
        }
      }}
      className="w-full border-none bg-transparent px-0 py-0 text-[12.5px] text-text outline-none ring-1 ring-inset ring-validated"
    />
  );
}

export interface DataGridProps {
  table: EngineTable;
  selectedColumnIds: Set<ColumnId>;
  onToggleColumn: (id: ColumnId) => void;
  onToggleAllColumns: (ids: ColumnId[], select: boolean) => void;
  onReorderVisibleColumns: (newVisibleOrder: ColumnId[]) => void;
  onEditCell: (rowId: RowId, columnId: ColumnId, value: string) => void;
  selectedRowIds: Set<RowId>;
  onToggleRow: (id: RowId) => void;
  onToggleAllRows: (ids: RowId[], select: boolean) => void;
  /** Lignes en faute (étape « Contrôler les lignes ») : surlignées. */
  flaggedRowIds?: Set<RowId>;
  /** Format d'affichage par colonne (ex. montants en FCFA) — jamais appliqué à la donnée. */
  columnFormats?: Record<ColumnId, DisplayFormat>;
}

export function DataGrid({
  table,
  selectedColumnIds,
  onToggleColumn,
  onToggleAllColumns,
  onReorderVisibleColumns,
  onEditCell,
  selectedRowIds,
  onToggleRow,
  onToggleAllRows,
  flaggedRowIds,
  columnFormats,
}: DataGridProps) {
  const [editingCell, setEditingCell] = React.useState<{ rowId: RowId; columnId: ColumnId } | null>(null);
  const visibleColumns = React.useMemo(() => table.columns.filter((c) => !c.hidden), [table.columns]);
  const [dragOverId, setDragOverId] = React.useState<ColumnId | null>(null);
  const dragIdRef = React.useRef<ColumnId | null>(null);

  const columnDefs = React.useMemo<ColumnDef<Row>[]>(
    () => [
      { id: '__row_number', header: '', size: 40 },
      { id: '__select_row', header: '', size: 32 },
      { id: '__select_column', header: '', size: 32 },
      ...visibleColumns.map(
        (col): ColumnDef<Row> => ({
          id: col.id,
          header: col.name,
          size: 200,
          accessorFn: (row) => row.cells[col.id] ?? '',
          cell: (ctx) => {
            const rowId = ctx.row.original.id;
            const value = ctx.getValue<string>();
            const isEditing = editingCell?.rowId === rowId && editingCell?.columnId === col.id;
            return (
              <EditableCell
                value={value}
                format={columnFormats?.[col.id]}
                isEditing={isEditing}
                onStartEdit={() => setEditingCell({ rowId, columnId: col.id })}
                onCommit={(next) => {
                  setEditingCell(null);
                  if (next !== null && next !== value) onEditCell(rowId, col.id, next);
                }}
              />
            );
          },
        }),
      ),
    ],
    [visibleColumns, editingCell, onEditCell, columnFormats],
  );

  const reactTable = useReactTable({
    data: table.rows,
    columns: columnDefs,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (row) => row.id,
  });

  const parentRef = React.useRef<HTMLDivElement>(null);
  const rowModel = reactTable.getRowModel();

  const virtualizer = useVirtualizer({
    count: rowModel.rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  });

  const virtualRows = virtualizer.getVirtualItems();
  const totalSize = virtualizer.getTotalSize();
  const paddingTop = virtualRows.length > 0 ? virtualRows[0].start : 0;
  const paddingBottom = virtualRows.length > 0 ? totalSize - virtualRows[virtualRows.length - 1].end : 0;

  const allVisibleSelected = visibleColumns.length > 0 && visibleColumns.every((c) => selectedColumnIds.has(c.id));
  // Mémoïsé : la grille se re-rend à chaque défilement (virtualisation), inutile de reparcourir
  // toutes les lignes tant que ni la table ni la sélection n'ont changé.
  const allRowsSelected = React.useMemo(
    () => table.rows.length > 0 && table.rows.every((r) => selectedRowIds.has(r.id)),
    [table.rows, selectedRowIds],
  );

  const handleDrop = (targetId: ColumnId) => {
    const draggedId = dragIdRef.current;
    setDragOverId(null);
    dragIdRef.current = null;
    if (!draggedId || draggedId === targetId) return;
    const ids = visibleColumns.map((c) => c.id);
    const fromIndex = ids.indexOf(draggedId);
    const toIndex = ids.indexOf(targetId);
    if (fromIndex === -1 || toIndex === -1) return;
    const reordered = [...ids];
    reordered.splice(fromIndex, 1);
    reordered.splice(toIndex, 0, draggedId);
    onReorderVisibleColumns(reordered);
  };

  return (
    <div className="flex h-full flex-col overflow-hidden border border-border bg-surface">
      <div ref={parentRef} className="flex-1 overflow-auto">
        <table className="w-full border-collapse text-left text-[12.5px]">
          <thead className="sticky top-0 z-10 bg-surface-alt">
            <tr>
              {reactTable.getFlatHeaders().map((header, i) => {
                if (header.column.id === '__row_number') {
                  return <th key={header.id} style={{ width: header.getSize() }} className="border-b border-r border-border" />;
                }
                if (header.column.id === '__select_row') {
                  return (
                    <th key={header.id} style={{ width: header.getSize() }} className="border-b border-r border-border px-1.5">
                      <Checkbox
                        checked={allRowsSelected}
                        onChange={() => onToggleAllRows(table.rows.map((r) => r.id), !allRowsSelected)}
                        aria-label="Sélectionner toutes les lignes"
                      />
                    </th>
                  );
                }
                if (header.column.id === '__select_column') {
                  return (
                    <th key={header.id} style={{ width: header.getSize() }} className="border-b border-r border-border px-1.5">
                      <Checkbox
                        checked={allVisibleSelected}
                        onChange={() => onToggleAllColumns(visibleColumns.map((c) => c.id), !allVisibleSelected)}
                        aria-label="Sélectionner toutes les colonnes visibles"
                      />
                    </th>
                  );
                }
                const columnId = header.column.id;
                const isSelected = selectedColumnIds.has(columnId);
                return (
                  <th
                    key={header.id}
                    style={{ width: header.getSize() }}
                    draggable
                    onDragStart={() => {
                      dragIdRef.current = columnId;
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverId(columnId);
                    }}
                    onDragLeave={() => setDragOverId((id) => (id === columnId ? null : id))}
                    onDrop={(e) => {
                      e.preventDefault();
                      handleDrop(columnId);
                    }}
                    className={cn(
                      'cursor-grab select-none border-b border-r border-border px-2 py-1.5 font-semibold text-text-muted last:border-r-0',
                      isSelected && 'bg-validated-bg text-validated',
                      dragOverId === columnId && 'outline outline-2 -outline-offset-2 outline-text-muted',
                    )}
                    title={i >= LEADING_COLUMNS ? 'Glisser pour réordonner' : undefined}
                  >
                    <span className="flex items-center gap-1">
                      <GripVertical size={11} className="shrink-0 text-text-faint" />
                      <span
                        className="truncate"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleColumn(columnId);
                        }}
                        title="Cliquer pour sélectionner cette colonne"
                      >
                        {flexRender(header.column.columnDef.header, header.getContext())}
                      </span>
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {paddingTop > 0 && (
              <tr>
                <td style={{ height: paddingTop }} colSpan={columnDefs.length} />
              </tr>
            )}
            {virtualRows.map((virtualRow) => {
              const row = rowModel.rows[virtualRow.index];
              const rowSelected = selectedRowIds.has(row.original.id);
              const rowFlagged = flaggedRowIds?.has(row.original.id) ?? false;
              return (
                <tr
                  key={row.id}
                  className={cn(
                    'h-[28px]',
                    virtualRow.index % 2 === 1 && 'bg-bg/40',
                    rowFlagged && 'bg-destructive-bg/70',
                    rowSelected && 'bg-validated-bg/40',
                  )}
                >
                  {row.getVisibleCells().map((cell) => {
                    if (cell.column.id === '__row_number') {
                      return (
                        <td
                          key={cell.id}
                          className={cn('border-b border-r border-border px-2 py-1 text-text-faint', rowFlagged && 'border-l-2 border-l-destructive text-destructive')}
                          title={rowFlagged ? 'Ligne en faute (voir la colonne de contrôle)' : undefined}
                        >
                          {virtualRow.index + 1}
                        </td>
                      );
                    }
                    if (cell.column.id === '__select_row') {
                      return (
                        <td key={cell.id} className="border-b border-r border-border px-1.5">
                          <Checkbox
                            checked={rowSelected}
                            onChange={() => onToggleRow(row.original.id)}
                            aria-label={`Sélectionner la ligne ${virtualRow.index + 1}`}
                          />
                        </td>
                      );
                    }
                    if (cell.column.id === '__select_column') {
                      return <td key={cell.id} className="border-b border-r border-border" />;
                    }
                    return (
                      <td
                        key={cell.id}
                        style={{ width: cell.column.getSize() }}
                        className={cn(
                          'truncate border-b border-r border-border px-2 py-1 last:border-r-0',
                          selectedColumnIds.has(cell.column.id) && 'bg-validated-bg/40',
                        )}
                      >
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
            {paddingBottom > 0 && (
              <tr>
                <td style={{ height: paddingBottom }} colSpan={columnDefs.length} />
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between border-t border-border px-3 py-1 text-[11px] text-text-muted">
        <span>{table.rows.length.toLocaleString('fr-FR')} lignes</span>
        <span>
          {visibleColumns.length} colonnes visibles
          {visibleColumns.length !== table.columns.length ? ` (${table.columns.length - visibleColumns.length} masquées)` : ''}
        </span>
      </div>
    </div>
  );
}
