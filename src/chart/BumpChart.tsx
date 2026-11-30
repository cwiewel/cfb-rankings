import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { line, curveBumpX } from 'd3-shape';
import { inkOn } from '../lib/color';
import { useElementWidth } from './useElementWidth';

/**
 * A generic rank-over-time chart. It knows nothing about polls or teams:
 * give it column labels and series of ranks (null = unranked) and it draws
 * rank 1 at the top, `maxRank` at the bottom, and an "unranked" band below.
 *
 * Interaction: the pointer (or arrow keys, once the chart has focus) picks the
 * nearest ranked point; that series is temporarily highlighted and a tooltip
 * shows. Click / Enter toggles a persistent highlight via onToggleHighlight.
 * Highlighted series get full color, a thicker line, and a rank at each point;
 * everything else goes gray.
 */

export interface BumpSeries {
  id: string;
  name: string;
  /** Line and dot color (already adjusted for the theme). */
  color: string;
  /** One entry per column; null means unranked in that column. */
  ranks: (number | null)[];
  /** Optional per-column tie flags ("T-5"). */
  tied?: boolean[];
}

export interface BumpHover {
  column: number;
  /** Series at the hovered point: several when tied, or every series that dropped out here. */
  ids: string[];
  /** True when hovering the unranked band (ids are the series that just dropped out). */
  unranked: boolean;
}

export interface BumpChartProps {
  columns: string[];
  /** Indexes of columns to emphasize in the header (e.g. the final poll). */
  emphasizedColumns?: number[];
  maxRank: number;
  series: BumpSeries[];
  highlightedIds?: string[];
  onToggleHighlight?: (id: string) => void;
  /** Tooltip body for a hovered point. Defaults to name and rank. */
  renderTooltip?: (hover: BumpHover) => ReactNode;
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
const PILL_H = 18;
const GRID_EVERY = 5;
const TOOLTIP_OFFSET = 16;
const TOOLTIP_FLIP_ROOM = 300;
/** Must match .team-label / .rank-pill in index.css. */
const LABEL_FONT = '12px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const PILL_FONT = '600 11px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

interface Segment {
  key: string;
  seriesId: string;
  d: string;
  color: string;
  ranked: boolean;
}

interface EdgeLabel {
  rank: number;
  ids: string[];
  prefix: string;
  text: string;
}

const rankText = (s: BumpSeries, col: number) => {
  const r = s.ranks[col];
  return r == null ? '' : s.tied?.[col] ? `T-${r}` : String(r);
};

/** Groups the series ranked in one column into labels, joining teams that share a rank. */
function edgeLabels(series: BumpSeries[], col: number): EdgeLabel[] {
  const byRank = new Map<number, BumpSeries[]>();
  for (const s of series) {
    const r = s.ranks[col];
    if (r == null) continue;
    byRank.set(r, [...(byRank.get(r) ?? []), s]);
  }
  return [...byRank.entries()]
    .sort(([a], [b]) => a - b)
    .map(([rank, group]) => {
      group.sort((a, b) => a.name.localeCompare(b.name));
      const tied = group.length > 1 || group.some((s) => s.tied?.[col]);
      return { rank, ids: group.map((s) => s.id), prefix: tied ? `T-${rank} ` : '', text: group.map((s) => s.name).join(' / ') };
    });
}

/** Ranked series in a column, grouped by rank (ties share a group), top first. */
function rankGroups(series: BumpSeries[], col: number): { rank: number; ids: string[] }[] {
  return edgeLabels(series, col).map(({ rank, ids }) => ({ rank, ids }));
}

let measureCtx: CanvasRenderingContext2D | null | undefined;
function textWidth(text: string, font = LABEL_FONT): number {
  measureCtx ??= document.createElement('canvas').getContext('2d');
  if (!measureCtx) return text.length * 7;
  measureCtx.font = font;
  return measureCtx.measureText(text).width;
}

/** Room needed outside the plot for the rank ticks plus the widest label. */
function gutterFor(labels: EdgeLabel[]): number {
  const widest = Math.max(0, ...labels.map((l) => textWidth(l.prefix + l.text)));
  return NAME_GAP + widest + EDGE_PAD;
}

function defaultTooltip(series: Map<string, BumpSeries>, hover: BumpHover, columns: string[]) {
  return (
    <>
      <div className="tooltip-title">{columns[hover.column]}</div>
      {hover.ids.map((id) => {
        const s = series.get(id);
        if (!s) return null;
        return (
          <div key={id} className="tooltip-row">
            <span className="line-key" style={{ background: s.color }} />
            <strong>{hover.unranked ? 'Dropped' : rankText(s, hover.column)}</strong> {s.name}
          </div>
        );
      })}
    </>
  );
}

export function BumpChart({
  columns,
  emphasizedColumns = [],
  maxRank,
  series,
  highlightedIds = [],
  onToggleHighlight,
  renderTooltip,
  unrankedLabel = 'NR',
  ariaLabel,
}: BumpChartProps) {
  const [containerRef, containerWidth] = useElementWidth<HTMLDivElement>();
  const svgRef = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<BumpHover | null>(null);
  const n = columns.length;

  const seriesById = useMemo(() => new Map(series.map((s) => [s.id, s])), [series]);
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
  const nrTop = nrY - ROW * 0.6;
  const height = nrY + ROW + BOTTOM;
  const y = (rank: number | null) => (rank == null ? nrY : yRank(rank));

  const segments = useMemo(() => {
    const path = line<[number, number]>().curve(curveBumpX);
    const out: Segment[] = [];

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
          out.push({ key: `${s.id}-${run[0]![0]}`, seriesId: s.id, d: path(run)!, color: s.color, ranked: runRanked });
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
    return out;
    // x and y are pure functions of n, left, plotW, and maxRank.
  }, [series, n, left, plotW, maxRank]);

  // ---- Hover / focus ------------------------------------------------------

  /** The nearest ranked point (or the dropped-out teams, in the NR band) at column `col`, height `py`. */
  function pointAt(col: number, py: number): BumpHover | null {
    if (py >= nrTop) {
      const ids = col > 0 ? series.filter((s) => s.ranks[col] == null && s.ranks[col - 1] != null).map((s) => s.id) : [];
      return ids.length ? { column: col, ids, unranked: true } : null;
    }
    const target = (py - TOP) / ROW + 1;
    let best: { rank: number; ids: string[] } | null = null;
    for (const g of rankGroups(series, col)) {
      if (!best || Math.abs(g.rank - target) < Math.abs(best.rank - target)) best = g;
    }
    if (!best || Math.abs(best.rank - target) > 1.5) return null;
    return { column: col, ids: best.ids, unranked: false };
  }

  function onPointerMove(e: PointerEvent<SVGSVGElement>) {
    const rect = svgRef.current!.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const col = n <= 1 ? 0 : Math.round(((px - left) / plotW) * (n - 1));
    if (col < 0 || col > n - 1 || py < TOP - ROW / 2) return setHover(null);
    setHover(pointAt(col, py));
  }

  function firstPoint(): BumpHover | null {
    for (let col = 0; col < n; col++) {
      const g = rankGroups(series, col)[0];
      if (g) return { column: col, ids: g.ids, unranked: false };
    }
    return null;
  }

  /** Arrow keys walk the ranked points: left/right follows the current team when it can. */
  function onKeyDown(e: KeyboardEvent<SVGSVGElement>) {
    const cur = hover && !hover.unranked ? hover : null;
    const move = (next: BumpHover | null) => {
      e.preventDefault();
      if (next) setHover(next);
    };
    switch (e.key) {
      case 'ArrowLeft':
      case 'ArrowRight': {
        if (!cur) return move(firstPoint());
        const col = cur.column + (e.key === 'ArrowRight' ? 1 : -1);
        if (col < 0 || col >= n) return move(null);
        const groups = rankGroups(series, col);
        const same = groups.find((g) => g.ids.includes(cur.ids[0]!));
        if (same) return move({ column: col, ids: same.ids, unranked: false });
        const rank = seriesById.get(cur.ids[0]!)?.ranks[cur.column] ?? 1;
        const nearest = groups.reduce<(typeof groups)[number] | null>(
          (b, g) => (!b || Math.abs(g.rank - rank) < Math.abs(b.rank - rank) ? g : b),
          null,
        );
        return move(nearest && { column: col, ids: nearest.ids, unranked: false });
      }
      case 'ArrowUp':
      case 'ArrowDown': {
        if (!cur) return move(firstPoint());
        const groups = rankGroups(series, cur.column);
        const i = groups.findIndex((g) => g.ids.includes(cur.ids[0]!));
        const g = groups[i + (e.key === 'ArrowDown' ? 1 : -1)];
        return move(g ? { column: cur.column, ids: g.ids, unranked: false } : null);
      }
      case 'Enter':
      case ' ':
        if (hover && onToggleHighlight) {
          e.preventDefault();
          onToggleHighlight(hover.ids[0]!);
        }
        return;
      case 'Escape':
        setHover(null);
    }
  }

  // ---- Highlight state ----------------------------------------------------

  const activeIds = new Set([...highlightedIds, ...(hover?.ids ?? [])]);
  const focusMode = activeIds.size > 0;
  const isActive = (id: string) => activeIds.has(id);
  const activeSeries = series.filter((s) => isActive(s.id));

  const lineProps = (seg: Segment) => {
    const active = isActive(seg.seriesId);
    return {
      d: seg.d,
      className: focusMode && !active ? 'line muted' : 'line',
      stroke: focusMode && !active ? undefined : seg.color,
      strokeWidth: active ? 3 : 2,
      strokeOpacity: seg.ranked ? (focusMode && !active ? 1 : 0.9) : focusMode && !active ? 0.6 : 0.45,
      strokeDasharray: seg.ranked ? undefined : '2 4',
    };
  };
  // Draw order: inactive under active, unranked under ranked.
  const orderedSegments = [...segments].sort(
    (a, b) => Number(isActive(a.seriesId)) - Number(isActive(b.seriesId)) || Number(a.ranked) - Number(b.ranked),
  );

  const ranks = Array.from({ length: maxRank }, (_, i) => i + 1);

  // Tooltip anchor: the hovered point, flipped left near the right edge.
  const tooltip = hover && (() => {
    const first = seriesById.get(hover.ids[0]!);
    const ty = hover.unranked ? nrY : y(first?.ranks[hover.column] ?? null);
    const tx = x(hover.column);
    const flip = tx + TOOLTIP_FLIP_ROOM > width;
    return {
      style: {
        left: flip ? undefined : tx + TOOLTIP_OFFSET,
        right: flip ? width - tx + TOOLTIP_OFFSET : undefined,
        top: Math.max(0, Math.min(ty - 20, height - 140)),
      },
      body: renderTooltip ? renderTooltip(hover) : defaultTooltip(seriesById, hover, columns),
    };
  })();

  return (
    <div className="bump-chart" ref={containerRef}>
      <svg
        ref={svgRef}
        width={width}
        height={height}
        role="img"
        aria-label={`${ariaLabel}. Use arrow keys to move between points and Enter to highlight a team.`}
        tabIndex={0}
        className={hover ? 'has-hover' : undefined}
        onPointerMove={onPointerMove}
        onPointerLeave={() => setHover(null)}
        onClick={() => hover && onToggleHighlight?.(hover.ids[0]!)}
        onKeyDown={onKeyDown}
        onFocus={(e) => e.target === e.currentTarget && !hover && setHover(firstPoint())}
        onBlur={() => setHover(null)}
      >
        {/* Column guides and headers */}
        {columns.map((label, i) => (
          <g key={i}>
            <line className="grid" x1={x(i)} x2={x(i)} y1={TOP - ROW / 2} y2={nrY + ROW / 2} />
            <text
              className={`col-label${emphasizedColumns.includes(i) ? ' final' : ''}${hover?.column === i ? ' current' : ''}`}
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
        <rect className="nr-band" x={left - ROW / 2} y={nrTop} width={plotW + ROW} height={ROW * 1.2} rx={4} />
        <text className="nr-label" x={left - TICK_GAP} y={nrY} dy="0.35em" textAnchor="end">
          {unrankedLabel}
        </text>
        <text className="nr-label" x={plotRight + TICK_GAP} y={nrY} dy="0.35em">
          {unrankedLabel}
        </text>

        {/* Crosshair at the hovered column */}
        {hover && <line className="crosshair" x1={x(hover.column)} x2={x(hover.column)} y1={TOP - ROW / 2} y2={nrY + ROW / 2} />}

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

        {/* Lines */}
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          {orderedSegments.map((seg) => (
            <path key={seg.key} {...lineProps(seg)} />
          ))}
        </g>

        {/* Dots for every ranked point not drawn as a rank pill */}
        <g>
          {series.map((s) =>
            isActive(s.id)
              ? null
              : s.ranks.map((r, i) =>
                  r == null ? null : (
                    <circle
                      key={`${s.id}-${i}`}
                      className={focusMode ? 'dot muted' : 'dot'}
                      cx={x(i)}
                      cy={yRank(r)}
                      r={DOT_R}
                      fill={focusMode ? undefined : s.color}
                    />
                  ),
                ),
          )}
        </g>

        {/* Active series: a rank at every point */}
        <g>
          {activeSeries.map((s) =>
            s.ranks.map((r, i) => {
              if (r == null) return null;
              const text = rankText(s, i);
              const w = Math.max(PILL_H + 2, textWidth(text, PILL_FONT) + 10);
              return (
                <g key={`${s.id}-${i}`} transform={`translate(${x(i)},${yRank(r)})`}>
                  <rect className="rank-pill-bg" x={-w / 2} y={-PILL_H / 2} width={w} height={PILL_H} rx={PILL_H / 2} fill={s.color} />
                  <text className="rank-pill" textAnchor="middle" dy="0.35em" fill={inkOn(s.color)}>
                    {text}
                  </text>
                </g>
              );
            }),
          )}
        </g>

        {/* Team names at both ends; ties share one label */}
        {startLabels.map((l) => (
          <text
            key={`s${l.rank}`}
            className={`team-label${focusMode && !l.ids.some(isActive) ? ' dim' : ''}`}
            x={left - NAME_GAP}
            y={yRank(l.rank)}
            dy="0.35em"
            textAnchor="end"
          >
            {l.prefix && <tspan className="tie">{l.prefix}</tspan>}
            {l.text}
          </text>
        ))}
        {endLabels.map((l) => (
          <text
            key={`e${l.rank}`}
            className={`team-label${focusMode && !l.ids.some(isActive) ? ' dim' : ''}`}
            x={plotRight + NAME_GAP}
            y={yRank(l.rank)}
            dy="0.35em"
          >
            {l.prefix && <tspan className="tie">{l.prefix}</tspan>}
            {l.text}
          </text>
        ))}
      </svg>

      <div className="chart-tooltip" role="status" aria-live="polite" hidden={!tooltip} style={tooltip?.style}>
        {tooltip?.body}
      </div>
    </div>
  );
}
