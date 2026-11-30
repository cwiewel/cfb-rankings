import { useMemo } from 'react';
import { line, curveBumpX } from 'd3-shape';
import { useElementWidth } from './useElementWidth';

/**
 * A generic rank-over-time chart. It knows nothing about polls or teams:
 * give it column labels and series of ranks (null = unranked) and it draws
 * rank 1 at the top, `maxRank` at the bottom, and an "unranked" band below.
 * Shared ranks in a column are treated as ties ("T-5").
 */

export interface BumpSeries {
  id: string;
  name: string;
  /** Line and dot color (already adjusted for the theme). */
  color: string;
  /** One entry per column; null means unranked in that column. */
  ranks: (number | null)[];
}

export interface BumpChartProps {
  columns: string[];
  /** Indexes of columns to emphasize in the header (e.g. the final poll). */
  emphasizedColumns?: number[];
  maxRank: number;
  series: BumpSeries[];
  /** Label for the unranked band. */
  unrankedLabel?: string;
  ariaLabel: string;
}

const ROW = 24;
const TOP = 44;
const BOTTOM = 16;
/** Distance from the plot edge to the rank ticks, and to the team names. */
const TICK_GAP = 12;
const NAME_GAP = 34;
const EDGE_PAD = 8;
const MIN_COL = 64;
const DOT_R = 4;
const GRID_EVERY = 5;
/** Must match .team-label in index.css. */
const LABEL_FONT = '12px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

interface Segment {
  key: string;
  d: string;
  color: string;
  ranked: boolean;
}

interface EdgeLabel {
  rank: number;
  prefix: string;
  text: string;
}

/** Groups the series ranked in one column into labels, joining ties. */
function edgeLabels(series: BumpSeries[], col: number): EdgeLabel[] {
  const byRank = new Map<number, string[]>();
  for (const s of series) {
    const r = s.ranks[col];
    if (r == null) continue;
    byRank.set(r, [...(byRank.get(r) ?? []), s.name]);
  }
  return [...byRank.entries()]
    .sort(([a], [b]) => a - b)
    .map(([rank, names]) => ({
      rank,
      prefix: names.length > 1 ? `T-${rank} ` : '',
      text: names.sort().join(' / '),
    }));
}

let measureCtx: CanvasRenderingContext2D | null | undefined;
function textWidth(text: string): number {
  measureCtx ??= document.createElement('canvas').getContext('2d');
  if (!measureCtx) return text.length * 7;
  measureCtx.font = LABEL_FONT;
  return measureCtx.measureText(text).width;
}

/** Room needed outside the plot for the rank ticks plus the widest label. */
function gutterFor(labels: EdgeLabel[]): number {
  const widest = Math.max(0, ...labels.map((l) => textWidth(l.prefix + l.text)));
  return NAME_GAP + widest + EDGE_PAD;
}

export function BumpChart({
  columns,
  emphasizedColumns = [],
  maxRank,
  series,
  unrankedLabel = 'NR',
  ariaLabel,
}: BumpChartProps) {
  const [containerRef, containerWidth] = useElementWidth<HTMLDivElement>();
  const n = columns.length;

  const startLabels = useMemo(() => edgeLabels(series, 0), [series]);
  const endLabels = useMemo(() => edgeLabels(series, n - 1), [series, n]);
  const left = useMemo(() => gutterFor(startLabels), [startLabels]);
  const right = useMemo(() => gutterFor(endLabels), [endLabels]);

  const plotW = Math.max((n - 1) * MIN_COL, containerWidth - left - right);
  const plotRight = left + plotW;
  const width = left + plotW + right;

  const x = (col: number) => (n <= 1 ? left + plotW / 2 : left + (col / (n - 1)) * plotW);
  const yRank = (rank: number) => TOP + (rank - 1) * ROW;
  const nrY = yRank(maxRank) + ROW * 1.75;
  const height = nrY + ROW + BOTTOM;
  const y = (rank: number | null) => (rank == null ? nrY : yRank(rank));

  const segments = useMemo(() => {
    const path = line<[number, number]>().curve(curveBumpX);
    const unranked: Segment[] = [];
    const ranked: Segment[] = [];

    for (const s of series) {
      const firstRanked = s.ranks.findIndex((r) => r != null);
      const lastRanked = s.ranks.findLastIndex((r) => r != null);
      if (firstRanked === -1) continue;

      // Walk adjacent column pairs, merging consecutive pairs of the same kind
      // (ranked→ranked vs. anything touching the NR band) into one path.
      let run: [number, number][] = [];
      let runRanked: boolean | null = null;
      const flush = () => {
        if (run.length > 1 && runRanked !== null) {
          const seg = { key: `${s.id}-${run[0]![0]}`, d: path(run)!, color: s.color, ranked: runRanked };
          (runRanked ? ranked : unranked).push(seg);
        }
        run = [];
        runRanked = null;
      };

      // Include one step into the band before the first and after the last
      // ranked column, so entries and exits are visible.
      const from = Math.max(0, firstRanked - 1);
      const to = Math.min(n - 1, lastRanked + 1);
      for (let i = from; i < to; i++) {
        const a = s.ranks[i] ?? null;
        const b = s.ranks[i + 1] ?? null;
        const isRanked = a != null && b != null;
        if (runRanked !== isRanked) {
          flush();
          runRanked = isRanked;
          run.push([x(i), y(a)]);
        }
        run.push([x(i + 1), y(b)]);
      }
      flush();
    }
    return { unranked, ranked };
    // x and y are pure functions of n, left, plotW, and maxRank.
  }, [series, n, left, plotW, maxRank]);

  const ranks = Array.from({ length: maxRank }, (_, i) => i + 1);

  return (
    <div className="bump-chart" ref={containerRef}>
      <svg width={width} height={height} role="img" aria-label={ariaLabel}>
        {/* Column guides and headers */}
        {columns.map((label, i) => (
          <g key={i}>
            <line className="grid" x1={x(i)} x2={x(i)} y1={TOP - ROW / 2} y2={nrY + ROW / 2} />
            <text
              className={`col-label${emphasizedColumns.includes(i) ? ' final' : ''}`}
              x={x(i)}
              y={TOP - ROW}
              textAnchor="middle"
            >
              {label}
            </text>
          </g>
        ))}

        {/* Light horizontal guides every few ranks */}
        {ranks
          .filter((r) => r === 1 || r % GRID_EVERY === 0)
          .map((r) => (
            <line key={r} className="grid" x1={left} x2={plotRight} y1={yRank(r)} y2={yRank(r)} />
          ))}

        {/* Unranked band */}
        <rect className="nr-band" x={left - ROW / 2} y={nrY - ROW * 0.6} width={plotW + ROW} height={ROW * 1.2} rx={4} />
        <text className="nr-label" x={left - TICK_GAP} y={nrY} dy="0.35em" textAnchor="end">
          {unrankedLabel}
        </text>
        <text className="nr-label" x={plotRight + TICK_GAP} y={nrY} dy="0.35em">
          {unrankedLabel}
        </text>

        {/* Rank ticks on both sides */}
        {ranks.map((r) => (
          <g key={r}>
            <text className="rank-tick" x={left - TICK_GAP} y={yRank(r)} dy="0.35em" textAnchor="end">
              {r}
            </text>
            <text className="rank-tick" x={plotRight + TICK_GAP} y={yRank(r)} dy="0.35em">
              {r}
            </text>
          </g>
        ))}

        {/* Lines: unranked stretches underneath, faint and dashed */}
        <g fill="none" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          {segments.unranked.map((seg) => (
            <path key={seg.key} d={seg.d} stroke={seg.color} strokeOpacity={0.4} strokeDasharray="2 4" />
          ))}
          {segments.ranked.map((seg) => (
            <path key={seg.key} d={seg.d} stroke={seg.color} strokeOpacity={0.9} />
          ))}
        </g>

        {/* Dots at every ranked point */}
        <g>
          {series.map((s) =>
            s.ranks.map((r, i) =>
              r == null ? null : (
                <circle key={`${s.id}-${i}`} className="dot" cx={x(i)} cy={yRank(r)} r={DOT_R} fill={s.color}>
                  <title>{`${s.name}: ${r} (${columns[i]})`}</title>
                </circle>
              ),
            ),
          )}
        </g>

        {/* Team names at both ends; ties share one label */}
        {startLabels.map((l) => (
          <text key={`s${l.rank}`} className="team-label" x={left - NAME_GAP} y={yRank(l.rank)} dy="0.35em" textAnchor="end">
            {l.prefix && <tspan className="tie">{l.prefix}</tspan>}
            {l.text}
          </text>
        ))}
        {endLabels.map((l) => (
          <text key={`e${l.rank}`} className="team-label" x={plotRight + NAME_GAP} y={yRank(l.rank)} dy="0.35em">
            {l.prefix && <tspan className="tie">{l.prefix}</tspan>}
            {l.text}
          </text>
        ))}
      </svg>
    </div>
  );
}
