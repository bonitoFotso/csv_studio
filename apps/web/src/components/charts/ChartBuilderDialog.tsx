import * as React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Input } from '@/components/ui/input.tsx';
import type { DetectedType } from '@csv-studio/core/engine/profile.ts';
import type { ComputedChartBlock } from '@csv-studio/core/engine/reportSpecCompute.ts';
import { REPORT_SPEC_FORMAT_VERSION } from '@csv-studio/core/engine/reportSpec.ts';
import type { ChartBlock, ChartType, ReportSpec } from '@csv-studio/core/engine/reportSpec.ts';
import type { AggFn, BinningMode } from '@csv-studio/core/engine/operations/summarize.ts';
import type { DatePeriod } from '@csv-studio/core/engine/dateParse.ts';
import type { ColumnId, ColumnMapping, OperationReport, Table as EngineTable } from '@csv-studio/core/engine/types.ts';
import type { WorkspaceEntry } from '@/state/workspace.tsx';
import { buildTraceability } from '@/pdf/traceability.ts';
import { downloadBlob } from '@/lib/download.ts';
import { ChartPreview } from '@/components/charts/ChartPreview.tsx';
import { useWorkerCall } from '@/hooks/useWorkerCall.ts';
import { workerClient } from '@/worker/client.ts';

const CHART_TYPE_LABEL: Record<ChartType, string> = {
  bar: 'Barres',
  bar_stacked: 'Barres empilées',
  line: 'Ligne',
  pie: 'Camembert',
  donut: 'Anneau',
  histogram: 'Histogramme',
};

const AGG_FN_LABEL: Record<AggFn, string> = {
  count: 'compter les lignes',
  countDistinct: 'compter les valeurs distinctes',
  countNonEmpty: 'compter les valeurs non vides',
  sum: 'somme',
  avg: 'moyenne',
  min: 'minimum',
  max: 'maximum',
  median: 'médiane',
  first: 'première valeur',
  concat: 'concaténer',
};

const PERIOD_LABEL: Record<DatePeriod, string> = { day: 'jour', week: 'semaine', month: 'mois', quarter: 'trimestre', year: 'année' };

/**
 * Un seul menu au lieu de deux réglages séparés (normalisation + tranches) : c'est la réponse
 * directe au besoin "adapter la colonne au graphique" — brute, texte normalisé, tranches
 * numériques, ou périodes de date (jour/semaine/mois/trimestre/année, la seule façon utilisable de
 * grouper une colonne de dates sans une barre par jour exact).
 */
type XAdaptMode = 'raw' | 'text' | 'numeric_bins' | 'date_period';

interface UiAggregate {
  fn: AggFn;
  columnId: ColumnId;
  asName: string;
  separator: string;
}

function defaultAdaptMode(detected: DetectedType): XAdaptMode {
  return detected === 'date' ? 'date_period' : 'raw';
}

/** Nom de fichier sûr sur tous les systèmes : retire les caractères interdits (/ \\ : * ? " < > |) et les caractères de contrôle. */
function safeFileName(title: string): string {
  // eslint-disable-next-line no-control-regex
  const cleaned = title.replace(/[/\\:*?"<>|\u0000-\u001f]/g, '_').replace(/\s+/g, ' ').trim();
  return cleaned === '' || /^\.+$/.test(cleaned) ? 'graphique' : cleaned.slice(0, 120);
}

function newAggregate(columnId: ColumnId, index: number): UiAggregate {
  return { fn: 'count', columnId, asName: index === 0 ? 'valeur' : `valeur_${index + 1}`, separator: ', ' };
}

export function ChartBuilderDialog({
  entry,
  displayTable,
  reportsByIndex,
  auxiliaryTables,
  open,
  onOpenChange,
}: {
  entry: WorkspaceEntry;
  displayTable: EngineTable;
  reportsByIndex: Map<number, OperationReport>;
  /** Tables auxiliaires effectives (liens vivants résolus), voir `useActiveTable`. */
  auxiliaryTables: EngineTable[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const table = displayTable;
  const [chartType, setChartType] = React.useState<ChartType>('bar');
  const [title, setTitle] = React.useState('Graphique');
  const [orientation, setOrientation] = React.useState<'vertical' | 'horizontal'>('vertical');
  const [xColumnId, setXColumnId] = React.useState<ColumnId>(table.columns[0]?.id ?? '');
  const [xAdaptMode, setXAdaptMode] = React.useState<XAdaptMode>('raw');
  const [binMode, setBinMode] = React.useState<Exclude<BinningMode, { kind: 'date_period' }>['kind']>('fixed_width');
  const [binWidth, setBinWidth] = React.useState('10');
  const [binStart, setBinStart] = React.useState('');
  const [binCount, setBinCount] = React.useState('4');
  const [binBoundaries, setBinBoundaries] = React.useState('');
  const [period, setPeriod] = React.useState<DatePeriod>('month');
  const [aggregates, setAggregates] = React.useState<UiAggregate[]>([newAggregate(table.columns[0]?.id ?? '', 0)]);
  const [exporting, setExporting] = React.useState(false);
  const [exportError, setExportError] = React.useState<string | null>(null);

  // Profilage et calcul de l'aperçu dans le Worker, jamais sur le thread principal (invariant du
  // CLAUDE.md) : `computeAllProfiles` parcourt toute la table, `computeReport` l'agrège à chaque
  // changement de réglage. Rien n'est calculé tant que le dialogue est fermé.
  const { data: typeByColumn } = useWorkerCall(() => (open ? workerClient.detectColumnTypes(table) : null), [open, table]);
  // Vrai dès que l'utilisateur choisit lui-même le mode d'adaptation : le type détecté (qui arrive
  // de façon asynchrone) ne doit alors plus écraser son choix.
  const adaptChosenRef = React.useRef(false);

  React.useEffect(() => {
    if (!open) return;
    const firstColumn = table.columns[0]?.id ?? '';
    setChartType('bar');
    setTitle('Graphique');
    setOrientation('vertical');
    setXColumnId(firstColumn);
    adaptChosenRef.current = false;
    setXAdaptMode('raw');
    setBinMode('fixed_width');
    setBinWidth('10');
    setBinStart('');
    setBinCount('4');
    setBinBoundaries('');
    setPeriod('month');
    setAggregates([newAggregate(firstColumn, 0)]);
    setExportError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, table.columns]);

  React.useEffect(() => {
    if (!typeByColumn || adaptChosenRef.current) return;
    setXAdaptMode(defaultAdaptMode(typeByColumn[xColumnId] ?? 'text'));
  }, [typeByColumn, xColumnId]);

  const xDetectedType: DetectedType = typeByColumn?.[xColumnId] ?? 'text';
  const isPieLike = chartType === 'pie' || chartType === 'donut';
  const isBar = chartType === 'bar' || chartType === 'bar_stacked';

  const changeXColumn = (id: ColumnId) => {
    setXColumnId(id);
    adaptChosenRef.current = false;
    if (typeByColumn) setXAdaptMode(defaultAdaptMode(typeByColumn[id] ?? 'text'));
  };

  const chooseAdaptMode = (mode: XAdaptMode) => {
    adaptChosenRef.current = true;
    setXAdaptMode(mode);
  };

  const changeChartType = (t: ChartType) => {
    setChartType(t);
    if ((t === 'pie' || t === 'donut') && aggregates.length > 1) setAggregates((prev) => prev.slice(0, 1));
    if (t === 'histogram' && (xDetectedType === 'integer' || xDetectedType === 'decimal') && xAdaptMode === 'raw') chooseAdaptMode('numeric_bins');
  };

  const binning: BinningMode | undefined = React.useMemo(() => {
    if (xAdaptMode === 'date_period') return { kind: 'date_period', period };
    if (xAdaptMode !== 'numeric_bins') return undefined;
    if (binMode === 'fixed_width') {
      const width = Number(binWidth);
      if (!Number.isFinite(width) || width <= 0) return undefined;
      const start = binStart.trim() === '' ? undefined : Number(binStart);
      // Un départ non numérique (NaN) ferait boucler indéfiniment le découpage en tranches du moteur.
      if (start !== undefined && !Number.isFinite(start)) return undefined;
      return { kind: 'fixed_width', width, start };
    }
    if (binMode === 'fixed_count') {
      const count = Number(binCount);
      if (!Number.isFinite(count) || count <= 0) return undefined;
      return { kind: 'fixed_count', count };
    }
    const boundaries = binBoundaries
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => !Number.isNaN(n));
    return boundaries.length < 2 ? undefined : { kind: 'explicit_boundaries', boundaries };
  }, [xAdaptMode, binMode, binWidth, binStart, binCount, binBoundaries, period]);

  const effectiveAggregates = isPieLike ? aggregates.slice(0, 1) : aggregates;
  const xColumnName = table.columns.find((c) => c.id === xColumnId)?.name;
  // Tranches numériques demandées mais réglage invalide : on bloque l'aperçu avec un message plutôt
  // que de retomber silencieusement sur un graphique en valeurs brutes.
  const binningInvalid = xAdaptMode === 'numeric_bins' && binning === undefined;
  const canBuild =
    !binningInvalid &&
    !!xColumnName &&
    effectiveAggregates.length > 0 &&
    effectiveAggregates.every((a) => a.asName.trim() !== '' && (a.fn === 'count' || a.columnId !== ''));

  const chartBlock: ChartBlock | null = React.useMemo(() => {
    if (!canBuild || !xColumnName) return null;
    const normalization = xAdaptMode === 'text' ? 'text' : xAdaptMode === 'date_period' ? 'date' : 'raw';
    return {
      type: 'chart',
      chartType,
      title: title.trim() || undefined,
      orientation: isBar ? orientation : undefined,
      summarize: {
        groupBy: [{ column: xColumnName, normalization, binning }],
        aggregates: effectiveAggregates.map((a) => ({
          fn: a.fn,
          column: a.fn === 'count' ? undefined : table.columns.find((c) => c.id === a.columnId)?.name,
          asName: a.asName.trim(),
          separator: a.fn === 'concat' ? a.separator : undefined,
        })),
      },
      x: xColumnName,
      series: effectiveAggregates.map((a) => ({ column: a.asName.trim() })),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canBuild, xColumnName, xAdaptMode, chartType, title, isBar, orientation, binning, JSON.stringify(effectiveAggregates), table.columns]);

  const buildSpec = (specTitle: string): ReportSpec | null => {
    if (!chartBlock) return null;
    return {
      formatVersion: REPORT_SPEC_FORMAT_VERSION,
      kind: 'report',
      title: specTitle,
      expectedColumns: table.columns.map((c) => c.name),
      blocks: [chartBlock],
    };
  };

  const identityMapping = React.useMemo<ColumnMapping>(() => Object.fromEntries(table.columns.map((c) => [c.name, c.name])), [table.columns]);

  const { data: previewReport, error: previewError } = useWorkerCall(() => {
    const spec = open ? buildSpec('aperçu') : null;
    return spec ? workerClient.computeReport(spec, table, identityMapping) : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, chartBlock, table, identityMapping]);
  const previewBlock = previewReport?.blocks[0];
  const computedBlock: ComputedChartBlock | null = chartBlock && !previewError && previewBlock?.type === 'chart' ? previewBlock : null;

  const exportPdf = async () => {
    const spec = buildSpec(title.trim() || 'Graphique');
    if (!spec) return;
    setExporting(true);
    setExportError(null);
    try {
      const computed = await workerClient.computeReport(spec, table, identityMapping).promise;
      const traceability = buildTraceability(entry.sourceTable, auxiliaryTables, entry.pipeline, reportsByIndex);
      const { renderReportPdfToBlob } = await import('@/pdf/exportReportPdfBrowser.tsx');
      const blob = await renderReportPdfToBlob({ report: computed, mode: 'draft', traceability });
      downloadBlob(`${safeFileName(title)}.pdf`, blob);
      onOpenChange(false);
    } catch {
      setExportError("Échec de l'export — vérifie les colonnes choisies.");
    } finally {
      setExporting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>Créer un graphique</DialogTitle>
        </DialogHeader>

        <div className="grid grid-cols-[300px_1fr] gap-4">
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-text-muted">Titre</label>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-text-muted">Type de graphique</label>
              <select
                value={chartType}
                onChange={(e) => changeChartType(e.target.value as ChartType)}
                className="h-8 w-full rounded-md border border-border bg-surface px-2 text-[13px]"
              >
                {(Object.keys(CHART_TYPE_LABEL) as ChartType[]).map((t) => (
                  <option key={t} value={t}>
                    {CHART_TYPE_LABEL[t]}
                  </option>
                ))}
              </select>
              {isBar && (
                <div className="mt-1.5 flex items-center gap-3 text-[12px]">
                  <label className="flex items-center gap-1">
                    <input type="radio" checked={orientation === 'vertical'} onChange={() => setOrientation('vertical')} /> vertical
                  </label>
                  <label className="flex items-center gap-1">
                    <input type="radio" checked={orientation === 'horizontal'} onChange={() => setOrientation('horizontal')} /> horizontal
                  </label>
                </div>
              )}
            </div>

            <div className="rounded-md border border-border p-2">
              <label className="mb-1 block text-xs font-medium text-text-muted">
                Axe / catégories — colonne détectée : {xDetectedType === 'date' ? 'date' : xDetectedType === 'integer' || xDetectedType === 'decimal' ? 'nombre' : 'texte'}
              </label>
              <select
                value={xColumnId}
                onChange={(e) => changeXColumn(e.target.value)}
                className="h-8 w-full rounded-md border border-border bg-surface px-2 text-[13px]"
              >
                {table.columns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>

              <label className="mt-2 mb-1 block text-xs font-medium text-text-muted">Adapter les données</label>
              <select
                value={xAdaptMode}
                onChange={(e) => chooseAdaptMode(e.target.value as XAdaptMode)}
                className="h-8 w-full rounded-md border border-border bg-surface px-2 text-[13px]"
              >
                <option value="raw">Brute (valeur exacte)</option>
                <option value="text">Texte normalisé (casse/accents/espaces)</option>
                <option value="numeric_bins">Découper en tranches numériques</option>
                <option value="date_period">Regrouper par période (date)</option>
              </select>

              {xAdaptMode === 'date_period' && (
                <select
                  value={period}
                  onChange={(e) => setPeriod(e.target.value as DatePeriod)}
                  className="mt-1.5 h-7 w-full rounded-md border border-border bg-surface px-1.5 text-[12px]"
                >
                  {(Object.keys(PERIOD_LABEL) as DatePeriod[]).map((p) => (
                    <option key={p} value={p}>
                      par {PERIOD_LABEL[p]}
                    </option>
                  ))}
                </select>
              )}

              {xAdaptMode === 'numeric_bins' && (
                <div className="mt-1.5 space-y-1.5">
                  <select
                    value={binMode}
                    onChange={(e) => setBinMode(e.target.value as typeof binMode)}
                    className="h-7 w-full rounded border border-border bg-surface px-1 text-[11.5px]"
                  >
                    <option value="fixed_width">largeur fixe</option>
                    <option value="fixed_count">nombre de tranches</option>
                    <option value="explicit_boundaries">bornes explicites</option>
                  </select>
                  {binMode === 'fixed_width' && (
                    <div className="flex items-center gap-1.5 text-[11.5px]">
                      <span>largeur</span>
                      <Input className="h-7 w-16" value={binWidth} onChange={(e) => setBinWidth(e.target.value)} />
                      <span>départ</span>
                      <Input className="h-7 w-16" placeholder="min" value={binStart} onChange={(e) => setBinStart(e.target.value)} />
                    </div>
                  )}
                  {binMode === 'fixed_count' && (
                    <div className="flex items-center gap-1.5 text-[11.5px]">
                      <span>nombre</span>
                      <Input className="h-7 w-16" value={binCount} onChange={(e) => setBinCount(e.target.value)} />
                    </div>
                  )}
                  {binMode === 'explicit_boundaries' && (
                    <Input className="h-7" placeholder="0, 10, 20, 30" value={binBoundaries} onChange={(e) => setBinBoundaries(e.target.value)} />
                  )}
                  {binningInvalid && (
                    <p className="text-[11px] text-destructive">
                      {binMode === 'fixed_width'
                        ? 'La largeur doit être un nombre strictement positif, et le départ un nombre (ou vide).'
                        : binMode === 'fixed_count'
                          ? 'Le nombre de tranches doit être un nombre strictement positif.'
                          : 'Indique au moins deux bornes numériques, séparées par des virgules.'}
                    </p>
                  )}
                </div>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-text-muted">{isPieLike ? 'Valeur' : 'Séries'}</label>
              <div className="space-y-1.5">
                {aggregates.map((a, i) => {
                  if (isPieLike && i > 0) return null;
                  return (
                    <div key={i} className="flex flex-wrap items-center gap-1.5">
                      <select
                        value={a.fn}
                        onChange={(e) => setAggregates((prev) => prev.map((x, idx) => (idx === i ? { ...x, fn: e.target.value as AggFn } : x)))}
                        className="h-7 rounded-md border border-border bg-surface px-1 text-[11.5px]"
                      >
                        {(Object.keys(AGG_FN_LABEL) as AggFn[]).map((fn) => (
                          <option key={fn} value={fn}>
                            {AGG_FN_LABEL[fn]}
                          </option>
                        ))}
                      </select>
                      {a.fn !== 'count' && (
                        <select
                          value={a.columnId}
                          onChange={(e) => setAggregates((prev) => prev.map((x, idx) => (idx === i ? { ...x, columnId: e.target.value } : x)))}
                          className="h-7 rounded-md border border-border bg-surface px-1 text-[11.5px]"
                        >
                          {table.columns.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      )}
                      <Input
                        className="h-7 w-20"
                        placeholder="nom"
                        value={a.asName}
                        onChange={(e) => setAggregates((prev) => prev.map((x, idx) => (idx === i ? { ...x, asName: e.target.value } : x)))}
                      />
                      {aggregates.length > 1 && !isPieLike && (
                        <Button variant="ghost" size="icon" onClick={() => setAggregates((prev) => prev.filter((_, idx) => idx !== i))}>
                          <Trash2 size={12} />
                        </Button>
                      )}
                    </div>
                  );
                })}
                {!isPieLike && (
                  <Button variant="ghost" size="sm" onClick={() => setAggregates((prev) => [...prev, newAggregate(table.columns[0]?.id ?? '', prev.length)])}>
                    <Plus size={12} /> Série
                  </Button>
                )}
                {isPieLike && aggregates.length > 1 && (
                  <p className="text-[11px] text-text-faint">Camembert/anneau n'affichent qu'une seule valeur — les séries en plus sont ignorées.</p>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex min-h-[240px] items-center justify-center rounded-md border border-border bg-surface p-3">
              {computedBlock ? (
                <ChartPreview block={computedBlock} />
              ) : (
                <p className="text-[12.5px] text-text-faint">Complète la configuration pour voir l'aperçu.</p>
              )}
            </div>
            {exportError && <p className="text-[11.5px] text-destructive">{exportError}</p>}
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Annuler
          </Button>
          <Button disabled={!computedBlock || exporting} onClick={() => void exportPdf()}>
            {exporting ? 'Export…' : 'Exporter ce graphique en PDF'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
