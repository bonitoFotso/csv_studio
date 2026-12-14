import * as React from 'react';
import { Undo2, Redo2, FileText, MessageSquare } from 'lucide-react';
import { canRedo, canUndo, moveCursor, redo, setStepNote, undo } from '@csv-studio/core/engine/pipeline.ts';
import type { OperationReport, Pipeline, Table } from '@csv-studio/core/engine/types.ts';
import { useWorkspace } from '@/state/workspace.tsx';
import { Button } from '@/components/ui/button.tsx';
import { operationLabel, buildPipelineReportText } from '@csv-studio/core/report.ts';
import { downloadTextFile } from '@/lib/download.ts';
import { suggestExportFilename } from '@csv-studio/core/csv.ts';
import { cn } from '@/lib/utils.ts';

export function PipelineSidebar({
  entryId,
  sourceTable,
  pipeline,
  reportsByIndex,
}: {
  entryId: string;
  sourceTable: Table;
  pipeline: Pipeline;
  reportsByIndex: Map<number, OperationReport>;
}) {
  const { setPipeline } = useWorkspace();
  const [editingNoteId, setEditingNoteId] = React.useState<string | null>(null);

  const exportReport = () => {
    const text = buildPipelineReportText(sourceTable, pipeline, reportsByIndex);
    downloadTextFile(suggestExportFilename(sourceTable.name, 'rapport.txt'), text, 'text/plain;charset=utf-8;');
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-border px-3 py-2">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-text-muted">Pipeline</span>
        <div className="flex gap-1">
          <Button variant="ghost" size="icon" disabled={!canUndo(pipeline)} onClick={() => setPipeline(entryId, undo(pipeline))} title="Annuler">
            <Undo2 size={14} />
          </Button>
          <Button variant="ghost" size="icon" disabled={!canRedo(pipeline)} onClick={() => setPipeline(entryId, redo(pipeline))} title="Rétablir">
            <Redo2 size={14} />
          </Button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        <button
          onClick={() => setPipeline(entryId, moveCursor(pipeline, 0))}
          className={cn(
            'flex w-full flex-col gap-0.5 border-b border-border px-3 py-2 text-left hover:bg-surface-alt',
            pipeline.cursor === 0 && 'bg-surface-alt',
          )}
        >
          <span className="text-[12.5px] font-medium text-text">Source</span>
          <span className="text-[11px] text-text-muted">{sourceTable.rows.length.toLocaleString('fr-FR')} lignes</span>
        </button>

        {pipeline.steps.map((step, i) => {
          const report = reportsByIndex.get(i);
          const delta = report ? report.rowsOut - report.rowsIn : 0;
          const isActive = pipeline.cursor === i + 1;
          return (
            <div key={step.operation.id} className={cn('group relative border-b border-border', isActive && 'bg-surface-alt', !step.operation.enabled && 'opacity-50')}>
              <button
                onClick={() => setPipeline(entryId, moveCursor(pipeline, i + 1))}
                className="flex w-full flex-col gap-0.5 px-3 py-2 pr-8 text-left hover:bg-surface-alt"
              >
                <span className="text-[12.5px] font-medium text-text">
                  {i + 1}. {step.operation.label ?? operationLabel(step.operation.type)}
                </span>
                {report && (
                  <span className="text-[11px] text-text-muted">
                    {report.rowsOut.toLocaleString('fr-FR')} lignes
                    {delta !== 0 && <span className={delta < 0 ? 'text-destructive' : 'text-validated'}> ({delta > 0 ? '+' : ''}{delta})</span>}
                  </span>
                )}
                {step.operation.note && editingNoteId !== step.operation.id && (
                  <span className="whitespace-pre-wrap text-[11px] italic text-text-muted">{step.operation.note}</span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setEditingNoteId(editingNoteId === step.operation.id ? null : step.operation.id)}
                title={step.operation.note ? 'Modifier la note' : 'Ajouter une note (pourquoi cette étape)'}
                aria-label="Note de l'étape"
                className={cn(
                  'absolute right-1.5 top-2 rounded p-1 text-text-faint hover:bg-bg hover:text-text',
                  !step.operation.note && 'opacity-0 group-hover:opacity-100 focus:opacity-100',
                )}
              >
                <MessageSquare size={12} />
              </button>
              {editingNoteId === step.operation.id && (
                <StepNoteEditor
                  initial={step.operation.note ?? ''}
                  onCancel={() => setEditingNoteId(null)}
                  onSave={(note) => {
                    setPipeline(entryId, setStepNote(pipeline, step.operation.id, note));
                    setEditingNoteId(null);
                  }}
                />
              )}
            </div>
          );
        })}

        {pipeline.steps.length === 0 && (
          <p className="px-3 py-4 text-[11.5px] text-text-faint">
            Aucune étape pour l'instant. Les opérations de colonnes, filtres, dédoublonnage et rapprochement viendront ici.
          </p>
        )}
      </div>

      <div className="border-t border-border p-2">
        <Button variant="ghost" size="sm" className="w-full justify-start" onClick={exportReport}>
          <FileText size={14} />
          Exporter le rapport (.txt)
        </Button>
      </div>
    </div>
  );
}

function StepNoteEditor({ initial, onSave, onCancel }: { initial: string; onSave: (note: string) => void; onCancel: () => void }) {
  const [draft, setDraft] = React.useState(initial);
  return (
    <div className="space-y-1.5 px-3 pb-2">
      <textarea
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onCancel();
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) onSave(draft);
        }}
        rows={3}
        placeholder="Pourquoi cette étape ? (reprise dans le rapport, le PDF et la recette)"
        className="w-full rounded-md border border-border bg-surface p-1.5 text-[11.5px] text-text outline-none"
      />
      <div className="flex justify-end gap-1">
        <Button variant="ghost" size="sm" onClick={onCancel}>
          Annuler
        </Button>
        <Button size="sm" onClick={() => onSave(draft)}>
          Enregistrer
        </Button>
      </div>
    </div>
  );
}
