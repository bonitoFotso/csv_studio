import * as React from 'react';
import { AlertTriangle, ArrowLeftRight, BarChart3, Copy, Download, FileText, Filter, FolderOpen, Layers, Link2, ListPlus, Save, Sigma, Sparkles } from 'lucide-react';
import { addStep, createOperation, updateStepParams } from '@csv-studio/core/engine/pipeline.ts';
import { buildAssistantProfileExport } from '@csv-studio/core/engine/assistantExport.ts';
import type { ReorderColumnsParams } from '@csv-studio/core/engine/operations/reorderColumns.ts';
import type { EditCellsParams } from '@csv-studio/core/engine/operations/editCells.ts';
import type { ColumnId, RowId } from '@csv-studio/core/engine/types.ts';
import { mergeVisibleReorder } from '@/lib/columnOrder.ts';
import { WorkspaceProvider, useActiveTable, useWorkspace } from '@/state/workspace.tsx';
import { ProjectBar } from '@/components/projects/ProjectBar.tsx';
import { TableTabs } from '@/components/TableTabs.tsx';
import { ImportZone } from '@/components/ImportZone.tsx';
import { DataGrid } from '@/components/DataGrid.tsx';
import { ColumnProfilePanel } from '@/components/ColumnProfilePanel.tsx';
import { PipelineSidebar } from '@/components/PipelineSidebar.tsx';
import { ExportDialog } from '@/components/ExportDialog.tsx';
import { ColumnToolbar } from '@/components/columns/ColumnToolbar.tsx';
import { RowToolbar } from '@/components/rows/RowToolbar.tsx';
import { AddColumnMenu } from '@/components/columns/AddColumnMenu.tsx';
import { TransformMenu } from '@/components/transform/TransformMenu.tsx';
import { FilterBuilderDialog } from '@/components/filters/FilterBuilderDialog.tsx';
import { DuplicatesDialog } from '@/components/duplicates/DuplicatesDialog.tsx';
import { EnrichJoinDialog } from '@/components/join/EnrichJoinDialog.tsx';
import { SaveRecipeDialog } from '@/components/recipes/SaveRecipeDialog.tsx';
import { LoadRecipeDialog } from '@/components/recipes/LoadRecipeDialog.tsx';
import { BatchRecipeDialog } from '@/components/recipes/BatchRecipeDialog.tsx';
import { AppendRowsDialog } from '@/components/append/AppendRowsDialog.tsx';
import { SummarizeDialog } from '@/components/summarize/SummarizeDialog.tsx';
import { ReportExportDialog } from '@/components/report/ReportExportDialog.tsx';
import { ChartBuilderDialog } from '@/components/charts/ChartBuilderDialog.tsx';
import { CompareDialog } from '@/components/compare/CompareDialog.tsx';
import { Button } from '@/components/ui/button.tsx';
import { TopProgressBar } from '@/components/ui/top-progress-bar.tsx';
import { LoadingScreen } from '@/components/ui/loading-screen.tsx';
import { useDelayedFlag } from '@/hooks/useDelayedFlag.ts';

function Workspace() {
  const { tables, activeId, activeProjectId, setPipeline, setTableLink } = useWorkspace();
  const active = useActiveTable();
  const [importOpen, setImportOpen] = React.useState(tables.length === 0);
  const [exportOpen, setExportOpen] = React.useState(false);
  const [exportFlaggedOnly, setExportFlaggedOnly] = React.useState(false);
  const [filterOpen, setFilterOpen] = React.useState(false);
  const [duplicatesOpen, setDuplicatesOpen] = React.useState(false);
  const [compareOpen, setCompareOpen] = React.useState(false);
  const [joinOpen, setJoinOpen] = React.useState(false);
  const [appendOpen, setAppendOpen] = React.useState(false);
  const [summarizeOpen, setSummarizeOpen] = React.useState(false);
  const [chartBuilderOpen, setChartBuilderOpen] = React.useState(false);
  const [reportExportOpen, setReportExportOpen] = React.useState(false);
  const [saveRecipeOpen, setSaveRecipeOpen] = React.useState(false);
  const [loadRecipeOpen, setLoadRecipeOpen] = React.useState(false);
  const [batchRecipeOpen, setBatchRecipeOpen] = React.useState(false);
  const [selectedColumnIds, setSelectedColumnIds] = React.useState<Set<string>>(new Set());
  const [selectedRowIds, setSelectedRowIds] = React.useState<Set<RowId>>(new Set());
  const [profileCopied, setProfileCopied] = React.useState(false);

  // `activeId` (synchrone) décide de l'écran affiché ; `active` (résultat du rejeu, calculé
  // dans le Worker) peut être transitoirement null même quand un onglet est ouvert — on ne
  // veut pas retomber sur l'écran d'import dans ce cas, juste montrer un état de calcul.
  const showImport = importOpen || !activeId;
  const showBusy = useDelayedFlag(active?.recalculating ?? false, 150);

  React.useEffect(() => {
    setSelectedColumnIds(new Set());
    setSelectedRowIds(new Set());
  }, [active?.entry.id]);

  // Changer de projet ne doit jamais laisser l'écran d'import d'un projet précédent affiché
  // par-dessus les onglets (déjà corrects, filtrés) du nouveau projet.
  React.useEffect(() => {
    setImportOpen(false);
  }, [activeProjectId]);

  // Lignes en faute selon la dernière étape « Contrôler les lignes » active, restreintes aux lignes
  // encore présentes (une étape posée ensuite peut en avoir filtré).
  const flaggedRowIds = React.useMemo(() => {
    if (!active) return new Set<RowId>();
    const { steps, cursor } = active.entry.pipeline;
    for (let i = Math.min(cursor, steps.length) - 1; i >= 0; i--) {
      if (steps[i].operation.type !== 'validate_rows' || !steps[i].operation.enabled) continue;
      const ids = new Set(active.reportsByIndex.get(i)?.affectedRowIds ?? []);
      return new Set(active.displayTable.rows.filter((r) => ids.has(r.id)).map((r) => r.id));
    }
    return new Set<RowId>();
  }, [active]);

  const flaggedTable = React.useMemo(
    () =>
      active && flaggedRowIds.size > 0
        ? { ...active.displayTable, name: `${active.displayTable.name} - a corriger`, rows: active.displayTable.rows.filter((r) => flaggedRowIds.has(r.id)) }
        : null,
    [active, flaggedRowIds],
  );

  const editCell = (rowId: RowId, columnId: ColumnId, value: string) => {
    if (!active) return;
    const pipeline = active.entry.pipeline;
    const atTip = pipeline.cursor === pipeline.steps.length;
    const lastStep = atTip ? pipeline.steps[pipeline.steps.length - 1] : undefined;
    if (lastStep?.operation.type === 'edit_cells') {
      const previous = lastStep.operation.params as EditCellsParams;
      const edits = [...previous.edits.filter((e) => !(e.rowId === rowId && e.columnId === columnId)), { rowId, columnId, value }];
      setPipeline(active.entry.id, updateStepParams(pipeline, lastStep.operation.id, { edits } satisfies EditCellsParams));
    } else {
      const operation = createOperation<EditCellsParams>('edit_cells', { edits: [{ rowId, columnId, value }] });
      setPipeline(active.entry.id, addStep(pipeline, operation));
    }
  };

  return (
    <div className="flex h-screen flex-col">
      <TopProgressBar active={showBusy} progress={active?.progress} />
      <ProjectBar />
      <TableTabs onOpenImport={() => setImportOpen(true)} onSelectTab={() => setImportOpen(false)} />

      {showImport ? (
        <div className="flex-1">
          <ImportZone onImported={() => setImportOpen(false)} />
        </div>
      ) : !active ? (
        <LoadingScreen label="Calcul en cours…" />
      ) : (
        active && (
          <>
            <div className="flex items-center justify-between border-b border-border px-3 py-1.5">
              <span className="cell-value shrink-0 text-[12.5px] text-text-muted">{active.entry.displayName}</span>
              <div className="flex flex-wrap justify-end gap-2">
                <Button size="sm" variant="outline" onClick={() => setDuplicatesOpen(true)}>
                  <Copy size={14} />
                  Doublons
                </Button>
                <Button size="sm" variant="outline" onClick={() => setCompareOpen(true)}>
                  <ArrowLeftRight size={14} />
                  Comparer
                </Button>
                <Button size="sm" variant="outline" onClick={() => setFilterOpen(true)}>
                  <Filter size={14} />
                  Filtrer
                </Button>
                <Button size="sm" variant="outline" onClick={() => setJoinOpen(true)}>
                  <Link2 size={14} />
                  Rapprocher
                </Button>
                <Button size="sm" variant="outline" onClick={() => setAppendOpen(true)}>
                  <ListPlus size={14} />
                  Ajouter des lignes
                </Button>
                <Button size="sm" variant="outline" onClick={() => setSummarizeOpen(true)}>
                  <Sigma size={14} />
                  Résumer
                </Button>
                <Button size="sm" variant="outline" onClick={() => setChartBuilderOpen(true)}>
                  <BarChart3 size={14} />
                  Graphique
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setExportFlaggedOnly(false);
                    setExportOpen(true);
                  }}
                >
                  <Download size={14} />
                  Exporter
                </Button>
                <Button size="sm" variant="outline" onClick={() => setReportExportOpen(true)}>
                  <FileText size={14} />
                  Rapport PDF
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    void navigator.clipboard.writeText(buildAssistantProfileExport(active.displayTable)).then(() => {
                      setProfileCopied(true);
                      setTimeout(() => setProfileCopied(false), 1500);
                    });
                  }}
                >
                  <Sparkles size={14} />
                  {profileCopied ? 'Copié !' : 'Copier pour un assistant'}
                </Button>
                <div className="mx-1 h-6 w-px bg-border" />
                <Button size="sm" variant="ghost" onClick={() => setLoadRecipeOpen(true)}>
                  <FolderOpen size={14} />
                  Charger une recette
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setBatchRecipeOpen(true)}>
                  <Layers size={14} />
                  Recette en lot
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setSaveRecipeOpen(true)}>
                  <Save size={14} />
                  Enregistrer la recette
                </Button>
              </div>
            </div>

            <div className="flex items-center gap-2 border-b border-border px-3 py-1.5">
              <AddColumnMenu entryId={active.entry.id} table={active.displayTable} pipeline={active.entry.pipeline} />
              <TransformMenu
                entryId={active.entry.id}
                table={active.displayTable}
                pipeline={active.entry.pipeline}
                selectedColumnIds={selectedColumnIds}
              />
              <div className="h-5 w-px bg-border" />
              <ColumnToolbar
                entryId={active.entry.id}
                table={active.displayTable}
                pipeline={active.entry.pipeline}
                selectedColumnIds={selectedColumnIds}
                onClearSelection={() => setSelectedColumnIds(new Set())}
                columnFormats={active.entry.columnFormats}
              />
            </div>

            {flaggedTable && (
              <div className="flex items-center gap-2 border-b border-border bg-destructive-bg/60 px-3 py-1.5 text-[12px]">
                <AlertTriangle size={14} className="text-destructive" />
                <span className="flex-1">
                  {flaggedTable.rows.length} ligne{flaggedTable.rows.length > 1 ? 's' : ''} en faute sur {active.displayTable.rows.length} — détail
                  dans la colonne de contrôle.
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setExportFlaggedOnly(true);
                    setExportOpen(true);
                  }}
                >
                  <Download size={13} /> Exporter les lignes à corriger
                </Button>
              </div>
            )}

            {active.brokenLinks.length > 0 && (
              <div className="space-y-1 border-b border-border bg-surface-alt px-3 py-1.5 text-[12px]">
                {active.brokenLinks.map((b) => (
                  <div key={b.auxTableId} className="flex items-center gap-2">
                    <span className="flex-1">
                      Lien vers « {active.entry.auxiliaryTables[b.auxTableId]?.name ?? 'onglet inconnu'} »{' '}
                      {b.reason === 'missing'
                        ? "rompu : l'onglet lié a été fermé ou son projet supprimé."
                        : 'ignoré : il crée une boucle entre onglets liés.'}{' '}
                      La dernière copie enregistrée est utilisée.
                    </span>
                    <Button size="sm" variant="ghost" onClick={() => setTableLink(active.entry.id, b.auxTableId, null)}>
                      Garder la copie et retirer le lien
                    </Button>
                  </div>
                ))}
              </div>
            )}

            {selectedRowIds.size > 0 && (
              <div className="flex items-center gap-2 border-b border-border px-3 py-1.5">
                <RowToolbar
                  entryId={active.entry.id}
                  table={active.displayTable}
                  pipeline={active.entry.pipeline}
                  selectedRowIds={selectedRowIds}
                  onClearSelection={() => setSelectedRowIds(new Set())}
                />
              </div>
            )}

            <div className="grid flex-1 grid-cols-[220px_1fr_280px] overflow-hidden">
              <div className="overflow-hidden border-r border-border">
                <PipelineSidebar
                  entryId={active.entry.id}
                  sourceTable={active.entry.sourceTable}
                  pipeline={active.entry.pipeline}
                  reportsByIndex={active.reportsByIndex}
                />
              </div>
              <div className="overflow-hidden p-2">
                <DataGrid
                  table={active.displayTable}
                  selectedColumnIds={selectedColumnIds}
                  onToggleColumn={(id) =>
                    setSelectedColumnIds((prev) => {
                      const next = new Set(prev);
                      if (next.has(id)) next.delete(id);
                      else next.add(id);
                      return next;
                    })
                  }
                  onToggleAllColumns={(ids, select) =>
                    setSelectedColumnIds((prev) => {
                      const next = new Set(prev);
                      for (const id of ids) {
                        if (select) next.add(id);
                        else next.delete(id);
                      }
                      return next;
                    })
                  }
                  onReorderVisibleColumns={(newVisibleOrder) => {
                    const order = mergeVisibleReorder(active.displayTable.columns, newVisibleOrder);
                    const operation = createOperation<ReorderColumnsParams>('reorder_columns', { order });
                    setPipeline(active.entry.id, addStep(active.entry.pipeline, operation));
                  }}
                  onEditCell={editCell}
                  flaggedRowIds={flaggedRowIds}
                  columnFormats={active.entry.columnFormats}
                  selectedRowIds={selectedRowIds}
                  onToggleRow={(id) =>
                    setSelectedRowIds((prev) => {
                      const next = new Set(prev);
                      if (next.has(id)) next.delete(id);
                      else next.add(id);
                      return next;
                    })
                  }
                  onToggleAllRows={(ids, select) =>
                    setSelectedRowIds((prev) => {
                      const next = new Set(prev);
                      for (const id of ids) {
                        if (select) next.add(id);
                        else next.delete(id);
                      }
                      return next;
                    })
                  }
                />
              </div>
              <div className="overflow-hidden border-l border-border">
                <ColumnProfilePanel table={active.displayTable} />
              </div>
            </div>

            <ExportDialog
              table={exportFlaggedOnly && flaggedTable ? flaggedTable : active.displayTable}
              open={exportOpen}
              onOpenChange={setExportOpen}
            />
            <FilterBuilderDialog
              entryId={active.entry.id}
              table={active.displayTable}
              pipeline={active.entry.pipeline}
              open={filterOpen}
              onOpenChange={setFilterOpen}
            />
            <DuplicatesDialog
              entryId={active.entry.id}
              table={active.displayTable}
              pipeline={active.entry.pipeline}
              open={duplicatesOpen}
              onOpenChange={setDuplicatesOpen}
            />
            <EnrichJoinDialog
              entryId={active.entry.id}
              table={active.displayTable}
              pipeline={active.entry.pipeline}
              open={joinOpen}
              onOpenChange={setJoinOpen}
            />
            <AppendRowsDialog
              entryId={active.entry.id}
              table={active.displayTable}
              pipeline={active.entry.pipeline}
              open={appendOpen}
              onOpenChange={setAppendOpen}
            />
            <CompareDialog entryId={active.entry.id} table={active.displayTable} open={compareOpen} onOpenChange={setCompareOpen} />
            <SummarizeDialog
              entryId={active.entry.id}
              table={active.displayTable}
              pipeline={active.entry.pipeline}
              open={summarizeOpen}
              onOpenChange={setSummarizeOpen}
            />
            <SaveRecipeDialog entry={active.entry} auxiliaryTables={active.auxiliaryTables} open={saveRecipeOpen} onOpenChange={setSaveRecipeOpen} />
            <LoadRecipeDialog entry={active.entry} open={loadRecipeOpen} onOpenChange={setLoadRecipeOpen} />
            <BatchRecipeDialog open={batchRecipeOpen} onOpenChange={setBatchRecipeOpen} />
            <ReportExportDialog
              entry={active.entry}
              displayTable={active.displayTable}
              reportsByIndex={active.reportsByIndex}
              auxiliaryTables={active.auxiliaryTables}
              open={reportExportOpen}
              onOpenChange={setReportExportOpen}
            />
            <ChartBuilderDialog
              entry={active.entry}
              displayTable={active.displayTable}
              reportsByIndex={active.reportsByIndex}
              auxiliaryTables={active.auxiliaryTables}
              open={chartBuilderOpen}
              onOpenChange={setChartBuilderOpen}
            />
          </>
        )
      )}
    </div>
  );
}

function App() {
  return (
    <WorkspaceProvider>
      <Workspace />
    </WorkspaceProvider>
  );
}

export default App;
