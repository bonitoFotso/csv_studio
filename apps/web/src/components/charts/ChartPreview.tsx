import { computeBarChartGeometry, computeLineChartGeometry, computePieChartGeometry } from '@/pdf/reportGeometry.ts';
import type { ComputedChartBlock } from '@csv-studio/core/engine/reportSpecCompute.ts';

/**
 * Contrepartie écran de `apps/web/src/pdf/charts.tsx` : mêmes fonctions de géométrie
 * (`reportGeometry.ts`, sans dépendance DOM), rendues en SVG natif du navigateur plutôt qu'en
 * primitives `@react-pdf/renderer` — un écart entre les deux serait un bug de `reportGeometry.ts`,
 * jamais un bug de rendu (voir son commentaire d'en-tête).
 */

const SERIES_COLOR_VARS = ['--color-chart-1', '--color-chart-2', '--color-chart-3', '--color-chart-4', '--color-chart-5', '--color-chart-6'];
function seriesColor(index: number): string {
  return `var(${SERIES_COLOR_VARS[index % SERIES_COLOR_VARS.length]})`;
}

const WIDTH = 560;
const HEIGHT = 260;
const MARGIN = { top: 8, right: 12, bottom: 30, left: 44 };
const PLOT_WIDTH = WIDTH - MARGIN.left - MARGIN.right;
const PLOT_HEIGHT = HEIGHT - MARGIN.top - MARGIN.bottom;
const LEGEND_HEIGHT = 20;

function Legend({ series }: { series: { label: string }[] }) {
  if (series.length <= 1) return null;
  return (
    <g transform="translate(0, 4)">
      {series.map((s, i) => (
        <g key={i} transform={`translate(${MARGIN.left + i * 110}, 0)`}>
          <rect width={8} height={8} rx={1.5} fill={seriesColor(i)} />
          <text x={12} y={7.5} fontSize={10} fill="var(--color-text-muted)">
            {s.label}
          </text>
        </g>
      ))}
    </g>
  );
}

function BarOrHistogramChart({ block, stacked, horizontal }: { block: ComputedChartBlock; stacked: boolean; horizontal: boolean }) {
  const geo = computeBarChartGeometry(block.categories, block.series, { width: PLOT_WIDTH, height: PLOT_HEIGHT }, { stacked, horizontal });
  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT + LEGEND_HEIGHT}`} width="100%" role="img" aria-label={block.title ?? 'Graphique en barres'}>
      <Legend series={block.series} />
      <g transform={`translate(${MARGIN.left}, ${MARGIN.top + LEGEND_HEIGHT})`}>
        <line x1={0} y1={PLOT_HEIGHT} x2={PLOT_WIDTH} y2={PLOT_HEIGHT} stroke="var(--color-border)" strokeWidth={1} />
        <line x1={0} y1={0} x2={0} y2={PLOT_HEIGHT} stroke="var(--color-border)" strokeWidth={1} />
        {geo.yTicks.map((t, i) => (
          <g key={i}>
            <line x1={0} y1={t.position} x2={PLOT_WIDTH} y2={t.position} stroke="var(--color-border)" strokeWidth={0.5} />
            <text x={-8} y={t.position + 3} fontSize={10} textAnchor="end" fill="var(--color-text-faint)">
              {t.label}
            </text>
          </g>
        ))}
        {geo.bars.map((b, i) => (
          <rect key={i} x={b.x} y={b.y} width={Math.max(b.width, 0)} height={Math.max(b.height, 0)} fill={seriesColor(b.seriesIndex)} rx={2} />
        ))}
        {geo.xTicks.map((t, i) => (
          <text key={i} x={t.position} y={PLOT_HEIGHT + 18} fontSize={10} textAnchor="middle" fill="var(--color-text-faint)">
            {t.label}
          </text>
        ))}
      </g>
    </svg>
  );
}

const DASH_PATTERNS = [undefined, '4,2', '1,2', '6,2,1,2'];

function LineChart({ block }: { block: ComputedChartBlock }) {
  const geo = computeLineChartGeometry(block.categories, block.series, { width: PLOT_WIDTH, height: PLOT_HEIGHT });
  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT + LEGEND_HEIGHT}`} width="100%" role="img" aria-label={block.title ?? 'Graphique en ligne'}>
      <Legend series={block.series} />
      <g transform={`translate(${MARGIN.left}, ${MARGIN.top + LEGEND_HEIGHT})`}>
        <line x1={0} y1={PLOT_HEIGHT} x2={PLOT_WIDTH} y2={PLOT_HEIGHT} stroke="var(--color-border)" strokeWidth={1} />
        <line x1={0} y1={0} x2={0} y2={PLOT_HEIGHT} stroke="var(--color-border)" strokeWidth={1} />
        {geo.yTicks.map((t, i) => (
          <g key={i}>
            <line x1={0} y1={t.position} x2={PLOT_WIDTH} y2={t.position} stroke="var(--color-border)" strokeWidth={0.5} />
            <text x={-8} y={t.position + 3} fontSize={10} textAnchor="end" fill="var(--color-text-faint)">
              {t.label}
            </text>
          </g>
        ))}
        {geo.series.map((s, i) => (
          <path key={i} d={s.path} stroke={seriesColor(i)} strokeWidth={2} fill="none" strokeDasharray={DASH_PATTERNS[i % DASH_PATTERNS.length]} />
        ))}
        {geo.series.map((s, i) =>
          s.points.map((p, pi) => <circle key={`${i}-${pi}`} cx={p.x} cy={p.y} r={2.5} fill={seriesColor(i)} />),
        )}
        {geo.xTicks.map((t, i) => (
          <text key={i} x={t.position} y={PLOT_HEIGHT + 18} fontSize={10} textAnchor="middle" fill="var(--color-text-faint)">
            {t.label}
          </text>
        ))}
      </g>
    </svg>
  );
}

function PieOrDonutChart({ block, donut }: { block: ComputedChartBlock; donut: boolean }) {
  const values = block.series[0]?.values ?? [];
  const size = 180;
  const geo = computePieChartGeometry(block.categories, values, { width: size, height: size }, { donut });
  return (
    <svg viewBox={`0 0 ${WIDTH} ${size + 8}`} width="100%" role="img" aria-label={block.title ?? 'Graphique circulaire'}>
      <g transform="translate(10, 4)">
        {geo.slices.map((s, i) => (
          <path key={i} d={s.path} fill={seriesColor(i)} stroke="var(--color-surface)" strokeWidth={1.5} transform={`translate(${geo.cx}, ${geo.cy})`} />
        ))}
      </g>
      <g transform={`translate(${size + 30}, 8)`}>
        {geo.slices.map((s, i) => (
          <g key={i} transform={`translate(0, ${i * 20})`}>
            <rect width={9} height={9} rx={1.5} fill={seriesColor(i)} />
            <text x={13} y={8.5} fontSize={11} fill="var(--color-text)">
              {s.label} — {(s.fraction * 100).toFixed(0)}% ({s.value})
            </text>
          </g>
        ))}
      </g>
    </svg>
  );
}

export function ChartPreview({ block }: { block: ComputedChartBlock }) {
  switch (block.chartType) {
    case 'bar':
      return <BarOrHistogramChart block={block} stacked={false} horizontal={block.orientation === 'horizontal'} />;
    case 'bar_stacked':
      return <BarOrHistogramChart block={block} stacked={true} horizontal={block.orientation === 'horizontal'} />;
    case 'histogram':
      return <BarOrHistogramChart block={block} stacked={false} horizontal={false} />;
    case 'line':
      return <LineChart block={block} />;
    case 'pie':
      return <PieOrDonutChart block={block} donut={false} />;
    case 'donut':
      return <PieOrDonutChart block={block} donut={true} />;
  }
}
