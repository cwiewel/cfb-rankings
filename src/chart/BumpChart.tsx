import {
  Fragment,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { line, curveBumpX } from 'd3-shape';
import { inkOn } from '../lib/color';
import { usePrefersReducedMotion, useTweened } from './motion';
import { useElementWidth } from './useElementWidth';

/**
 * A generic rank-over-time chart. It knows nothing about polls or teams:
 * give it column labels and series of ranks (null = unranked) and it draws
 * rank 1 at the top, `maxRank` at the bottom, and an "unranked" band below.
 *
 * `visibleRange` zooms to a window of columns. Every series always spans
 * every column, so changing the window (or the series) animates smoothly:
 * positions tween, and series fade in and out as they're added or removed.
 *
 * Interaction: the pointer (or arrow keys, once the chart has focus) picks the
 * nearest ranked point; that series is temporarily highlighted and a tooltip
 * shows. Click / Enter toggles a persistent highlight via onToggleHighlight.
 * On touch, a tap inspects a point and a second tap on it toggles the highlight.
 * Highlighted series get full color, a thicker line, and a rank at each point;
 * everything else goes gray.
 */

export interface BumpSeries {
  id: string;
  name: string;
  /** Line and dot color (already adjusted for the theme). */
  color: string;
  /**
   * One entry per column: a rank, null for unranked (drawn in the NR band), or
   * undefined for "not shown" (a gap in the line, e.g. a season the team was
   * outside the selected conference).
   */
  ranks: (number | null | undefined)[];
  /** Optional per-column tie flags ("T-5"). */
  tied?: boolean[];
}

export type HoverSource = 'pointer' | 'touch' | 'keyboard';

export interface BumpHover {
  /** Column index (into `columns`, not the visible window). */
  column: number;
  /** Series at the hovered point: several when tied, or every series that dropped out here. */
  ids: string[];
  /** True when hovering the unranked band (ids are the series that just dropped out). */
  unranked: boolean;
  source: HoverSource;
}

export interface BumpChartProps {
  columns: string[];
  /** First and last column to show (inclusive). Defaults to all columns. */
  visibleRange?: [number, number];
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
  /**
   * Week mode: color each team's move into this column (up, down, new, dropped)
   * and grey out everything else. Team highlights are not drawn while it's set.
   */
  focusedColumn?: number | null;
  /** Column labels become clickable when this is set (the first column has nothing to compare to). */
  onFocusColumn?: (column: number | null) => void;
  /**
   * Makes every column label a link that calls this (e.g. a season opening on
   * the Season tab). Separate from week mode: nothing is focused on the chart.
   */
  onOpenColumn?: (column: number) => void;
  /** Tooltip for a column label opened with `onOpenColumn`. */
  openColumnTitle?: (column: number) => string;
  /**
   * A second poll's ranks for some teams, drawn as dashed lines in the team's
   * color when the team is highlighted (e.g. CFP over AP). One entry per
   * column: a rank, null for unranked in that poll that week (the NR band), or
   * undefined when that poll has no release that week (a gap).
   */
  overlays?: { id: string; ranks: (number | null | undefined)[] }[];
  /** Teams to light up as if hovered, from outside the chart (e.g. hovering a note about them). */
  previewIds?: string[];
  /** Narrowest a column may get before the chart scrolls sideways (default 64px). */
  minColumnWidth?: number;
  /**
   * Which teams get the dashed lines into and along the unranked band: all of
   * them (default), or only highlighted and hovered ones, for charts where
   * teams drop in and out so often that the dashes would bury the ranked lines.
   */
  unrankedLines?: 'all' | 'active';
  ariaLabel: string;
}

export type MoveKind = 'up' | 'down' | 'same' | 'new' | 'dropped';

/** How a team moved from `prev` to `now` (either may be unranked). */
export function moveKind(prev: number | null | undefined, now: number | null | undefined): MoveKind | null {
  if (prev == null && now == null) return null;
  if (prev == null) return 'new';
  if (now == null) return 'dropped';
  return now < prev ? 'up' : now > prev ? 'down' : 'same';
}

/**
 * How many spots a team fell (positive) or rose (negative). Unranked counts as
 * one spot below the bottom of the poll, so #5 to unranked in a Top 25 is a
 * 21-spot fall and unranked to #8 an 18-spot rise. Moves into or out of the
 * poll are minimums (the team's real spot outside it is unknown), so they're
 * shown as "21+". This is the one definition of biggest rise and fall for the app.
 */
export function rankChange(prev: number | null | undefined, now: number | null | undefined, pollSize: number): number {
  const out = pollSize + 1;
  return (now ?? out) - (prev ?? out);
}

const ROW = 24;
const TOP = 44;
const BOTTOM = 16;
/** Distance from the plot edge to the rank ticks, and to the team names. */
const TICK_GAP = 18;
const NAME_GAP = 40;
const EDGE_PAD = 8;
/** How far past the plot edge lines and dots stay visible (so end dots aren't cut in half). */
const CLIP_PAD = 14;
const MIN_COL = 64;
/** Widest team name the pinned (sticky) name column allows before cutting it with an ellipsis. */
const STICKY_NAME_MAX = 84;
/** The pinned column stops this far short of the plot edge, so edge dots stay whole. */
const STICKY_INSET = 10;
/** How much of the right-hand names must be on screen before the pinned names hide. */
const END_NAMES_SHOWN = 48;
const DOT_R = 4;
const PILL_H = 18;
const GRID_EVERY = 5;
const TOOLTIP_OFFSET = 16;
const TOOLTIP_FLIP_ROOM = 300;
const TWEEN_MS = 450;
/** Keep in sync with the fade-out animation in index.css. */
const EXIT_MS = 300;
/** Must match .team-label / .rank-pill in index.css. */
const LABEL_FONT = '12px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const PILL_FONT = '600 11px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

interface Segment {
  key: string;
  seriesId: string;
  d: string;
  color: string;
  ranked: boolean;
  exiting: boolean;
}

interface EdgeLabel {
  rank: number;
  ids: string[];
  prefix: string;
  /** Names in the same order as `ids`. */
  names: string[];
  text: string;
  /** Tied teams left out to fit (shown as "+N"). */
  more?: number;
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
      return { rank, ids: group.map((s) => s.id), prefix: tied ? `T-${rank} ` : '', names: group.map((s) => s.name), text: group.map((s) => s.name).join(' / ') };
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

/**
 * Shortens a label for the narrow pinned column. In order, until it fits in `max` px:
 * a tie becomes one name plus "+N" (dropping the "T-12" prefix, since the rank
 * tick sits right beside it), a trailing "State" becomes "St.", then the name is
 * cut with an ellipsis.
 */
function fitLabel(l: EdgeLabel, max: number): EdgeLabel {
  if (textWidth(l.prefix + l.text) <= max) return l;
  const more = l.ids.length - 1;
  const prefix = more ? '' : l.prefix;
  const room = max - textWidth(prefix + (more ? ` +${more}` : ''));
  let name = l.names[0]!;
  if (textWidth(name) > room) name = name.replace(/ State$/, ' St.');
  if (textWidth(name) > room) {
    while (name.length > 1 && textWidth(`${name}…`) > room) name = name.slice(0, -1);
    name = `${name.trimEnd()}…`;
  }
  return { ...l, prefix, ids: [l.ids[0]!], names: [name], text: name, more };
}

/** Width of a label in its shortest form short of an ellipsis (see fitLabel). */
function compactWidth(l: EdgeLabel): number {
  const more = l.ids.length - 1;
  const full = textWidth(l.prefix + l.text);
  const short = textWidth((more ? '' : l.prefix) + l.names[0]!.replace(/ State$/, ' St.') + (more ? ` +${more}` : ''));
  return Math.min(full, short);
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

const sameHover = (a: BumpHover | null, b: BumpHover | null) =>
  !!a && !!b && a.column === b.column && a.unranked === b.unranked && a.ids.join() === b.ids.join();

export function BumpChart({
  columns,
  visibleRange,
  emphasizedColumns = [],
  maxRank,
  series,
  highlightedIds = [],
  onToggleHighlight,
  renderTooltip,
  unrankedLabel = 'NR',
  focusedColumn = null,
  onFocusColumn,
  onOpenColumn,
  openColumnTitle,
  overlays,
  previewIds,
  minColumnWidth = MIN_COL,
  unrankedLines = 'all',
  ariaLabel,
}: BumpChartProps) {
  const [containerRef, containerWidth] = useElementWidth<HTMLDivElement>();
  const svgRef = useRef<SVGSVGElement>(null);
  const clipId = `clip-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const [hover, setHover] = useState<BumpHover | null>(null);
  const lastPointerType = useRef<string>('mouse');
  const tooltipRef = useRef<HTMLDivElement>(null);
  /** Rendered tooltip height, so a tall one (e.g. many teams dropping out at once) stays inside the chart. */
  const [tooltipH, setTooltipH] = useState(140);
  /** Column label that last had keyboard focus; it keeps the label row's tab stop. */
  const [labelFocus, setLabelFocus] = useState<number | null>(null);
  /** Team whose name at the edge of the chart is under the pointer. */
  const [labelHoverId, setLabelHoverId] = useState<string | null>(null);
  const reducedMotion = usePrefersReducedMotion();
  const n = columns.length;
  const [start, end] = visibleRange ?? [0, n - 1];

  const seriesById = useMemo(() => new Map(series.map((s) => [s.id, s])), [series]);
  const startLabels = useMemo(() => edgeLabels(series, start), [series, start]);
  const endLabels = useMemo(() => edgeLabels(series, end), [series, end]);
  const right = useMemo(() => gutterFor(endLabels), [endLabels]);
  const span = Math.max(1, end - start);

  // When the chart is wider than its container (phones, long ranges), the left
  // names are pinned and relabel to the leftmost week on screen as it scrolls.
  // The pinned column has one width for every week, so it doesn't jump.
  const labelsByColumn = useMemo(() => {
    const out = new Map<number, EdgeLabel[]>();
    for (let c = start; c <= end; c++) out.set(c, edgeLabels(series, c));
    return out;
  }, [series, start, end]);
  // Sized to the longest name in its short form (ties as "Name +1", "St." for
  // "State"), so a few long labels don't widen the column for every week.
  const stickyNameMax = useMemo(
    () => Math.min(STICKY_NAME_MAX, Math.ceil(Math.max(0, ...[...labelsByColumn.values()].flat().map(compactWidth)))),
    [labelsByColumn],
  );
  const stickyGutter = NAME_GAP + stickyNameMax + EDGE_PAD;
  const startGutter = useMemo(() => gutterFor(startLabels), [startLabels]);
  // Decided with the normal layout, so the (wider) pinned column never causes the overflow itself.
  const sticky = span * minColumnWidth + startGutter + right > containerWidth;
  const targetLeft = sticky ? stickyGutter : startGutter;
  const targetPlotW = Math.max(span * minColumnWidth, containerWidth - targetLeft - right);

  // Everything positional tweens together, so lines slide rather than jump.
  const layout = useTweened(
    { start, end: start + span, left: targetLeft, plotW: targetPlotW, maxRank },
    { duration: TWEEN_MS, snapKey: containerWidth, disabled: reducedMotion },
  );
  const { left, plotW } = layout;
  const plotRight = left + plotW;
  const width = left + plotW + right;

  const x = (col: number) => left + ((col - layout.start) / (layout.end - layout.start)) * plotW;
  const yRank = (rank: number) => TOP + (rank - 1) * ROW;
  const nrY = yRank(layout.maxRank) + ROW * 1.75;
  const nrTop = nrY - ROW * 0.6;
  const height = nrY + ROW + BOTTOM;
  const y = (rank: number | null) => (rank == null ? nrY : yRank(rank));

  /** Leftmost week fully clear of the pinned column at a given scroll offset. */
  const columnAtScroll = (scrollLeft: number) => {
    const colW = plotW / (layout.end - layout.start);
    const c = layout.start + Math.ceil((scrollLeft - STICKY_INSET + DOT_R) / colW - 1e-6);
    return Math.min(end, Math.max(start, c));
  };
  // Stored as a week index (not the raw offset), so scrolling re-renders only when the week changes.
  const [scrollCol, setScrollCol] = useState(start);
  const [scrolled, setScrolled] = useState(false);
  /** True once the right-hand names are on screen; the pinned names step aside so the plot keeps its room. */
  const [atEnd, setAtEnd] = useState(false);
  const syncScroll = () => {
    const el = containerRef.current;
    if (!el) return;
    setScrollCol(columnAtScroll(el.scrollLeft));
    setScrolled(el.scrollLeft > 0);
    setAtEnd(el.scrollLeft > 0 && el.scrollLeft + el.clientWidth > plotRight + NAME_GAP + END_NAMES_SHOWN);
  };
  // The mapping from offset to week changes when the layout does (range, width, Top N).
  useEffect(syncScroll, [left, plotW, layout.start, layout.end, start, end]);
  const stickyCol = Math.min(end, Math.max(start, scrollCol));
  const stickyW = Math.max(0, left - STICKY_INSET);

  // Series removed by a filter linger briefly so they can fade out.
  const [exiting, setExiting] = useState<BumpSeries[]>([]);
  const previousSeries = useRef(series);
  useEffect(() => {
    const now = new Set(series.map((s) => s.id));
    const gone = previousSeries.current.filter((s) => !now.has(s.id));
    previousSeries.current = series;
    if (reducedMotion || gone.length === 0) {
      setExiting((prev) => (prev.length ? [] : prev));
      return;
    }
    setExiting(gone);
    const timer = window.setTimeout(() => setExiting([]), EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [series, reducedMotion]);
  const ghosts = useMemo(() => exiting.filter((s) => !seriesById.has(s.id)), [exiting, seriesById]);

  const segments = useMemo(() => {
    const path = line<[number, number]>().curve(curveBumpX);
    const out: Segment[] = [];

    const add = (s: BumpSeries, isExiting: boolean) => {
      const firstRanked = s.ranks.findIndex((r) => r != null);
      const lastRanked = s.ranks.findLastIndex((r) => r != null);
      if (firstRanked === -1) return;

      // Walk adjacent column pairs, merging consecutive pairs of the same kind
      // (ranked→ranked vs. anything touching the NR band) into one path.
      let run: [number, number][] = [];
      let runStart = 0;
      let runRanked: boolean | null = null;
      const flush = () => {
        if (run.length > 1 && runRanked !== null) {
          out.push({
            key: `${s.id}-${runStart}`,
            seriesId: s.id,
            d: path(run)!,
            color: s.color,
            ranked: runRanked,
            exiting: isExiting,
          });
        }
        run = [];
        runRanked = null;
      };

      // Include one step into the band before the first and after the last
      // ranked column, so entries and exits are visible.
      const from = Math.max(0, firstRanked - 1);
      const to = Math.min(n - 1, lastRanked + 1);
      for (let i = from; i < to; i++) {
        const a = s.ranks[i];
        const b = s.ranks[i + 1];
        // A column that isn't shown breaks the line.
        if (a === undefined || b === undefined) {
          flush();
          continue;
        }
        const isRanked = a != null && b != null;
        if (runRanked !== isRanked) {
          flush();
          runRanked = isRanked;
          runStart = i;
          run.push([x(i), y(a)]);
        }
        run.push([x(i + 1), y(b)]);
      }
      flush();
    };

    for (const s of series) add(s, false);
    for (const s of ghosts) add(s, true);
    return out;
    // x and y are pure functions of `layout` and n.
  }, [series, ghosts, layout, n]);

  // ---- Hover / focus ------------------------------------------------------

  /** The nearest ranked point (or the dropped-out teams, in the NR band) at column `col`, height `py`. */
  function pointAt(col: number, py: number, source: HoverSource): BumpHover | null {
    if (py >= nrTop) {
      const ids = col > 0 ? series.filter((s) => s.ranks[col] === null && s.ranks[col - 1] != null).map((s) => s.id) : [];
      return ids.length ? { column: col, ids, unranked: true, source } : null;
    }
    const target = (py - TOP) / ROW + 1;
    let best: { rank: number; ids: string[] } | null = null;
    for (const g of rankGroups(series, col)) {
      if (!best || Math.abs(g.rank - target) < Math.abs(best.rank - target)) best = g;
    }
    if (!best || Math.abs(best.rank - target) > 1.5) return null;
    return { column: col, ids: best.ids, unranked: false, source };
  }

  function pointFromEvent(e: { clientX: number; clientY: number }, source: HoverSource): BumpHover | null {
    const rect = svgRef.current!.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const col = Math.round(layout.start + ((px - left) / plotW) * (layout.end - layout.start));
    if (col < start || col > end || py < TOP - ROW / 2) return null;
    return pointAt(col, py, source);
  }

  function onPointerMove(e: PointerEvent<SVGSVGElement>) {
    if (e.pointerType === 'touch') return; // touch inspects on tap instead
    // Over a team name: spotlight that team, with no point tooltip.
    const target = e.target as Element;
    if (hoverName(target)) return;
    if (target.closest('.col-label.clickable')) {
      setHover(null);
      setLabelHoverId(null);
      return;
    }
    setLabelHoverId(null);
    setHover(pointFromEvent(e, 'pointer'));
  }

  function onClick(e: MouseEvent<SVGSVGElement>) {
    if (lastPointerType.current === 'touch') {
      // First tap shows the tooltip; a second tap on the same point toggles the highlight.
      const tapped = pointFromEvent(e, 'touch');
      if (tapped && sameHover(hover, tapped)) onToggleHighlight?.(tapped.ids[0]!);
      else setHover(tapped);
      return;
    }
    if (hover) onToggleHighlight?.(hover.ids[0]!);
  }

  function firstPoint(): BumpHover | null {
    for (let col = start; col <= end; col++) {
      const g = rankGroups(series, col)[0];
      if (g) return { column: col, ids: g.ids, unranked: false, source: 'keyboard' };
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
        if (col < start || col > end) return move(null);
        const groups = rankGroups(series, col);
        const same = groups.find((g) => g.ids.includes(cur.ids[0]!));
        if (same) return move({ column: col, ids: same.ids, unranked: false, source: 'keyboard' });
        const rank = seriesById.get(cur.ids[0]!)?.ranks[cur.column] ?? 1;
        const nearest = groups.reduce<(typeof groups)[number] | null>(
          (b, g) => (!b || Math.abs(g.rank - rank) < Math.abs(b.rank - rank) ? g : b),
          null,
        );
        return move(nearest && { column: col, ids: nearest.ids, unranked: false, source: 'keyboard' });
      }
      case 'ArrowUp':
      case 'ArrowDown': {
        if (!cur) return move(firstPoint());
        const groups = rankGroups(series, cur.column);
        const i = groups.findIndex((g) => g.ids.includes(cur.ids[0]!));
        const g = groups[i + (e.key === 'ArrowDown' ? 1 : -1)];
        return move(g ? { column: cur.column, ids: g.ids, unranked: false, source: 'keyboard' } : null);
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

  // A hover from before a filter or range change may point at something no longer shown.
  const liveHover =
    hover && hover.column >= start && hover.column <= end && hover.ids.every((id) => seriesById.has(id)) ? hover : null;

  // ---- Highlight state ----------------------------------------------------

  const liveLabelHover = labelHoverId && seriesById.has(labelHoverId) ? labelHoverId : null;
  // Week mode replaces team highlighting rather than mixing two color systems.
  const week = focusedColumn != null && focusedColumn > 0 && focusedColumn >= start && focusedColumn <= end ? focusedColumn : null;
  const activeIds = new Set(
    week != null
      ? []
      : [...highlightedIds, ...(liveHover?.ids ?? []), ...(liveLabelHover ? [liveLabelHover] : []), ...(previewIds ?? [])],
  );
  const focusMode = week != null || activeIds.size > 0;
  /** Each drawn team's move into the focused week. */
  const weekMoves =
    week == null
      ? []
      : series.flatMap((s) => {
          const prev = s.ranks[week - 1] ?? null;
          const now = s.ranks[week] ?? null;
          const kind = moveKind(prev, now);
          return kind ? [{ id: s.id, prev, now, kind }] : [];
        });
  const isActive = (id: string) => activeIds.has(id);
  const activeSeries = series.filter((s) => isActive(s.id));

  const lineProps = (seg: Segment) => {
    const active = isActive(seg.seriesId);
    const muted = focusMode && !active;
    return {
      d: seg.d,
      className: `line${muted ? ' muted' : ''}${seg.exiting ? ' exiting' : ''}`,
      stroke: muted ? undefined : seg.color,
      strokeWidth: active ? 3 : 2,
      strokeOpacity: seg.ranked ? (muted ? 1 : 0.9) : muted ? 0.6 : 0.45,
      strokeDasharray: seg.ranked ? undefined : '2 4',
    };
  };
  // Draw order: unranked under ranked. The order never depends on what's
  // highlighted: moving a path in the DOM replays its fade-in, so re-sorting on
  // every hover would flash all the grey lines. Active lines are drawn a
  // second time in a layer on top instead.
  const orderedSegments = useMemo(
    () => [...segments].sort((a, b) => Number(a.ranked) - Number(b.ranked)),
    [segments],
  );
  const activeSegments = orderedSegments.filter((seg) => isActive(seg.seriesId));
  const baseSegments = unrankedLines === 'all' ? orderedSegments : orderedSegments.filter((seg) => seg.ranked);

  const ranks = Array.from({ length: Math.round(layout.maxRank) }, (_, i) => i + 1);
  const visibleCols = columns.map((_, i) => i).filter((i) => x(i) >= left - 1 && x(i) <= plotRight + 1);

  // Clickable column labels (weeks or seasons) and which one takes the tab stop:
  // the last one focused, else the focused week, else the first.
  const isClickableColumn = (i: number) => Boolean(onOpenColumn) || (Boolean(onFocusColumn) && i > 0);
  const clickableColumns = () => visibleCols.filter(isClickableColumn);
  const tabbableLabel = (() => {
    const row = clickableColumns();
    if (labelFocus != null && row.includes(labelFocus)) return labelFocus;
    if (week != null && row.includes(week)) return week;
    return row[0];
  })();
  const focusLabel = (i: number) => {
    setLabelFocus(i);
    svgRef.current?.querySelector<SVGTextElement>(`.col-label[data-column="${i}"]`)?.focus();
  };

  // Tooltip anchor: the hovered point, flipped left near the right edge.
  const tooltip =
    liveHover &&
    (() => {
      const first = seriesById.get(liveHover.ids[0]!);
      const ty = liveHover.unranked ? nrY : y(first?.ranks[liveHover.column] ?? null);
      const tx = x(liveHover.column);
      const flip = tx + TOOLTIP_FLIP_ROOM > width;
      return {
        // Flipped tooltips are placed by their right edge with a transform, not
        // with CSS `right`: in a sideways-scrolling chart `right` is measured
        // from the visible edge, not the end of the chart.
        style: {
          left: flip ? tx - TOOLTIP_OFFSET : tx + TOOLTIP_OFFSET,
          transform: flip ? 'translateX(-100%)' : undefined,
          top: Math.max(0, Math.min(ty - 20, height - tooltipH)),
        },
        body: renderTooltip ? renderTooltip(liveHover) : defaultTooltip(seriesById, liveHover, columns),
      };
    })();

  // Re-measure after every render; content changes with each hover.
  useLayoutEffect(() => {
    const h = tooltipRef.current?.offsetHeight;
    if (h && h !== tooltipH) setTooltipH(h);
  });

  /** A label's names, each clickable to toggle that team's highlight (like picking it in search). */
  const labelContent = (l: EdgeLabel) => (
    <>
      {l.prefix && <tspan className="tie">{l.prefix}</tspan>}
      {l.ids.map((id, i) => (
        <Fragment key={id}>
          {i > 0 && <tspan className={activeIds.size > 0 && !l.ids.some(isActive) ? 'dim' : undefined}> / </tspan>}
          <tspan
            className={`team-name${activeIds.size > 0 && !isActive(id) ? ' dim' : ''}`}
            data-team-id={id}
            onClick={(e) => {
              // Don't let the chart's own click handler toggle whatever point is under the cursor.
              e.stopPropagation();
              onToggleHighlight?.(id);
            }}
          >
            {l.names[i]}
          </tspan>
        </Fragment>
      ))}
      {l.more ? <tspan className="tie"> +{l.more}</tspan> : null}
    </>
  );

  /** Over a team name: spotlight that team, with no point tooltip. Returns whether it was one. */
  const hoverName = (target: Element) => {
    const name = target.closest('[data-team-id]');
    if (!name) return false;
    setHover(null);
    setLabelHoverId(name.getAttribute('data-team-id'));
    return true;
  };

  return (
    <div
      className={`bump-chart${sticky ? ' has-sticky' : ''}`}
      ref={containerRef}
      onScroll={sticky ? syncScroll : undefined}
      // Not measured yet (it started in a hidden tab): stay invisible rather than draw squeezed.
      style={containerWidth ? undefined : { visibility: 'hidden' }}
    >
      {sticky && (
        <svg
          className={`sticky-names${scrolled ? ' scrolled' : ''}${atEnd ? ' away' : ''}`}
          width={stickyW}
          height={height}
          style={{ marginRight: -stickyW }}
          aria-hidden="true"
          onPointerMove={(e) => {
            if (e.pointerType === 'touch') return;
            if (!hoverName(e.target as Element)) setLabelHoverId(null);
          }}
          onPointerLeave={() => setLabelHoverId(null)}
        >
          {/* Before scrolling, the header row stays uncovered so the first week's label isn't cut off. */}
          <rect className="sticky-bg" y={scrolled ? 0 : TOP - ROW / 2} width={stickyW} height={height} />
          {ranks.map((r) => (
            <text key={r} className="rank-tick" x={left - TICK_GAP} y={yRank(r)} dy="0.35em" textAnchor="end">
              {r}
            </text>
          ))}
          <text className="nr-label" x={left - TICK_GAP} y={nrY} dy="0.35em" textAnchor="end">
            {unrankedLabel}
          </text>
          {(labelsByColumn.get(stickyCol) ?? []).map((l) => (
            <text key={`p${l.rank}`} className="team-label" x={left - NAME_GAP} y={yRank(l.rank)} dy="0.35em" textAnchor="end">
              {labelContent(fitLabel(l, stickyNameMax))}
            </text>
          ))}
        </svg>
      )}
      <svg
        ref={svgRef}
        width={width}
        height={height}
        // A group, not an image: its column labels are buttons.
        role="group"
        aria-label={`${ariaLabel}. Use arrow keys to move between points and Enter to highlight a team.`}
        tabIndex={0}
        className={liveHover ? 'has-hover' : undefined}
        onPointerDown={(e) => (lastPointerType.current = e.pointerType)}
        onPointerMove={onPointerMove}
        onPointerLeave={(e) => {
          if (e.pointerType === 'touch') return;
          setHover(null);
          setLabelHoverId(null);
        }}
        onClick={onClick}
        onKeyDown={onKeyDown}
        onFocus={(e) => {
          // Only start at the first point for keyboard focus, not a click or tap.
          if (e.target === e.currentTarget && !hover && e.currentTarget.matches(':focus-visible')) setHover(firstPoint());
        }}
        onBlur={() => setHover(null)}
      >
        <defs>
          <clipPath id={clipId}>
            <rect x={left - CLIP_PAD} y={0} width={plotW + 2 * CLIP_PAD} height={height} />
          </clipPath>
        </defs>

        {/* Column guides and headers */}
        {/* Band behind the focused week */}
        {week != null && (
          <rect
            key={`band-${week}`}
            className="week-band"
            x={x(week) - (x(1) - x(0)) / 2}
            y={TOP - ROW * 1.75}
            width={x(1) - x(0)}
            height={nrY + ROW / 2 - (TOP - ROW * 1.75)}
            rx={6}
          />
        )}

        {visibleCols.map((i) => {
          const clickable = isClickableColumn(i);
          const activate = () => {
            if (onOpenColumn) onOpenColumn(i);
            else onFocusColumn!(week === i ? null : i);
          };
          return (
            <g key={i}>
              <line className="grid" x1={x(i)} x2={x(i)} y1={TOP - ROW / 2} y2={nrY + ROW / 2} />
              <text
                className={`col-label${emphasizedColumns.includes(i) ? ' final' : ''}${liveHover?.column === i ? ' current' : ''}${clickable ? ' clickable' : ''}${week === i ? ' focused' : ''}`}
                x={x(i)}
                y={TOP - ROW}
                textAnchor="middle"
                data-column={i}
                // Keyboard: the label row is one tab stop (roving tabindex);
                // Left/Right move between labels, Enter or Space activates one.
                role={clickable ? 'button' : undefined}
                tabIndex={clickable ? (i === tabbableLabel ? 0 : -1) : undefined}
                aria-label={
                  !clickable
                    ? undefined
                    : onOpenColumn
                      ? (openColumnTitle?.(i) ?? columns[i])
                      : `${week === i ? 'Hide' : 'Show'} who moved in ${columns[i]}`
                }
                aria-pressed={clickable && !onOpenColumn ? week === i : undefined}
                onFocus={() => setLabelFocus(i)}
                onKeyDown={
                  clickable
                    ? (e) => {
                        // Keep the chart's own arrow-key and Enter handling out of it.
                        e.stopPropagation();
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          activate();
                        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                          e.preventDefault();
                          const row = clickableColumns();
                          const next = row[row.indexOf(i) + (e.key === 'ArrowRight' ? 1 : -1)];
                          if (next != null) focusLabel(next);
                        } else if (e.key === 'Home' || e.key === 'End') {
                          e.preventDefault();
                          const row = clickableColumns();
                          const next = e.key === 'Home' ? row[0] : row.at(-1);
                          if (next != null) focusLabel(next);
                        }
                      }
                    : undefined
                }
                onClick={
                  clickable
                    ? (e) => {
                        e.stopPropagation();
                        activate();
                      }
                    : undefined
                }
              >
                {onOpenColumn && openColumnTitle && <title>{openColumnTitle(i)}</title>}
                {columns[i]}
              </text>
            </g>
          );
        })}

        {/* Light horizontal guides every few ranks */}
        {ranks
          .filter((r) => r === 1 || r % GRID_EVERY === 0)
          .map((r) => (
            <line key={r} className="grid" x1={left} x2={plotRight} y1={yRank(r)} y2={yRank(r)} />
          ))}

        {/* Unranked band */}
        <rect className="nr-band" x={left - ROW / 2} y={nrTop} width={plotW + ROW} height={ROW * 1.2} rx={4} />
        {!sticky && (
          <text className="nr-label" x={left - TICK_GAP} y={nrY} dy="0.35em" textAnchor="end">
            {unrankedLabel}
          </text>
        )}
        <text className="nr-label" x={plotRight + TICK_GAP} y={nrY} dy="0.35em">
          {unrankedLabel}
        </text>

        {/* Crosshair at the hovered column */}
        {liveHover && (
          <line className="crosshair" x1={x(liveHover.column)} x2={x(liveHover.column)} y1={TOP - ROW / 2} y2={nrY + ROW / 2} />
        )}

        {/* Rank ticks on both sides */}
        {ranks.map((r) => (
          <g key={r}>
            {!sticky && (
              <text className="rank-tick" x={left - TICK_GAP} y={yRank(r)} dy="0.35em" textAnchor="end">
                {r}
              </text>
            )}
            <text className="rank-tick" x={plotRight + TICK_GAP} y={yRank(r)} dy="0.35em">
              {r}
            </text>
          </g>
        ))}

        <g clipPath={`url(#${clipId})`}>
          {/* Lines */}
          <g fill="none" strokeLinecap="round" strokeLinejoin="round">
            {baseSegments.map((seg) => (
              <path key={seg.key} {...lineProps(seg)} />
            ))}
          </g>
          <g fill="none" strokeLinecap="round" strokeLinejoin="round">
            {activeSegments.map((seg) => (
              <path key={seg.key} {...lineProps(seg)} />
            ))}
          </g>

          {/* A second poll for highlighted teams: dashed lines with hollow points. */}
          {week == null &&
            overlays?.map((o) => {
              const s = seriesById.get(o.id);
              if (!s || !highlightedIds.includes(o.id)) return null;
              const path = line<[number, number]>().curve(curveBumpX);
              const runs: [number, number][][] = [];
              let run: [number, number][] = [];
              for (let c = Math.max(0, Math.floor(layout.start) - 1); c <= Math.min(n - 1, Math.ceil(layout.end) + 1); c++) {
                const r = o.ranks[c];
                if (r === undefined) {
                  if (run.length) runs.push(run);
                  run = [];
                } else run.push([x(c), y(r)]);
              }
              if (run.length) runs.push(run);
              return (
                <g key={`overlay-${o.id}`} className="overlay" stroke={s.color}>
                  {runs.map((pts, i) =>
                    pts.length > 1 ? <path key={i} d={path(pts)!} fill="none" strokeWidth={2} strokeDasharray="5 4" strokeLinecap="round" /> : null,
                  )}
                  {runs.flat().map(([cx, cy], i) => (
                    <circle key={`p${i}`} cx={cx} cy={cy} r={DOT_R - 0.5} className="overlay-dot" strokeWidth={1.75} />
                  ))}
                </g>
              );
            })}

          {/* Week mode: each team's move into the focused week, colored by direction */}
          {week != null && (
            <g fill="none" strokeLinecap="round">
              {[...weekMoves]
                .sort((a, b) => Number(a.kind !== 'same') - Number(b.kind !== 'same'))
                .map((m) => {
                  const x1 = x(week - 1);
                  const x2 = x(week);
                  const xm = (x1 + x2) / 2;
                  const y1 = y(m.prev);
                  const y2 = y(m.now);
                  const size = m.prev != null && m.now != null ? Math.abs(m.prev - m.now) : 4;
                  return (
                    <path
                      key={`${m.id}-move-${week}`}
                      className={`move ${m.kind}`}
                      d={`M${x1},${y1}C${xm},${y1} ${xm},${y2} ${x2},${y2}`}
                      strokeWidth={m.kind === 'same' ? 2 : Math.min(6, 2 + size * 0.35)}
                      strokeDasharray={m.kind === 'new' || m.kind === 'dropped' ? '4 4' : undefined}
                    />
                  );
                })}
              {weekMoves.map((m) =>
                m.kind === 'dropped' ? (
                  <circle key={`${m.id}-mdot-${week}`} className="move-dot dropped" cx={x(week - 1)} cy={y(m.prev)} r={DOT_R + 0.5} />
                ) : (
                  <circle key={`${m.id}-mdot-${week}`} className={`move-dot ${m.kind}`} cx={x(week)} cy={y(m.now)} r={DOT_R + 0.5} />
                ),
              )}
            </g>
          )}

          {/* Dots for every ranked point not drawn as a rank pill. Dots and pills
              are flat lists keyed by team and week: a nested array per team would be
              matched by position, so a team joining or leaving the highlight would
              remount (and re-fade) every team after it. */}
          <g>
            {[...series, ...ghosts].flatMap((s) => {
              if (isActive(s.id)) return [];
              const isGhost = !seriesById.has(s.id);
              return s.ranks.map((r, i) =>
                r == null ? null : (
                  <circle
                    key={`${s.id}-${i}`}
                    className={`dot${focusMode ? ' muted' : ''}${isGhost ? ' exiting' : ''}`}
                    cx={x(i)}
                    cy={yRank(r)}
                    r={DOT_R}
                    fill={focusMode ? undefined : s.color}
                  />
                ),
              );
            })}
          </g>

          {/* Active series: a rank at every point */}
          <g>
            {activeSeries.flatMap((s) =>
              s.ranks.map((r, i) => {
                if (r == null) return null;
                const text = rankText(s, i);
                const w = Math.max(PILL_H + 2, textWidth(text, PILL_FONT) + 10);
                return (
                  <g key={`${s.id}-${i}`} className="pill" transform={`translate(${x(i)},${yRank(r)})`}>
                    <rect className="rank-pill-bg" x={-w / 2} y={-PILL_H / 2} width={w} height={PILL_H} rx={PILL_H / 2} fill={s.color} />
                    <text className="rank-pill" textAnchor="middle" dy="0.35em" fill={inkOn(s.color)}>
                      {text}
                    </text>
                  </g>
                );
              }),
            )}
          </g>
        </g>

        {/* Team names at both ends of the visible range; ties share one label */}
        {!sticky && startLabels.map((l) => (
          <text key={`s${l.rank}`} className="team-label" x={left - NAME_GAP} y={yRank(l.rank)} dy="0.35em" textAnchor="end">
            {labelContent(l)}
          </text>
        ))}
        {endLabels.map((l) => (
          <text key={`e${l.rank}`} className="team-label" x={plotRight + NAME_GAP} y={yRank(l.rank)} dy="0.35em">
            {labelContent(l)}
          </text>
        ))}
      </svg>

      <div ref={tooltipRef} className="chart-tooltip" role="status" aria-live="polite" hidden={!tooltip} style={tooltip?.style}>
        {tooltip?.body}
      </div>
    </div>
  );
}
