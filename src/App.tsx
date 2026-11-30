import { useMemo, useState } from 'react';
import { BumpChart } from './chart/BumpChart';
import { RangeSlider } from './controls/RangeSlider';
import { SegmentedControl, type SegmentOption } from './controls/SegmentedControl';
import { useSeason, useStaticData } from './data/useData';
import type { DataIndex, PollKey, Season, Teams } from './data/types';
import { filterSeries } from './lib/filterSeries';
import { maxPollSize, pollToSeries } from './lib/pollToSeries';
import { THEMES, useThemeName } from './theme';

const POLL_ORDER: PollKey[] = ['ap', 'coaches', 'cfp'];
const SHORT_POLL_NAMES: Record<PollKey, string> = { ap: 'AP', coaches: 'Coaches', cfp: 'CFP' };
/** First season CFBD has each poll; used to explain disabled options. */
const POLL_FIRST_SEASON: Record<PollKey, number> = { ap: 1936, coaches: 2001, cfp: 2014 };
const TOP_N_CHOICES = [15, 10, 5];

/** The user's chosen poll if the season has it, else the first poll it does have. */
function effectivePoll(season: Season, wanted: PollKey): PollKey | null {
  if (season.polls[wanted]) return wanted;
  return POLL_ORDER.find((p) => season.polls[p]) ?? null;
}

export function App() {
  const data = useStaticData();
  if (!data) return <Shell status="Loading…" />;
  if ('error' in data) return <Shell status={data.error} />;
  return <Explorer index={data.index} teams={data.teams} />;
}

function Shell({ status }: { status: string }) {
  return (
    <main className="app">
      <p className="status">{status}</p>
    </main>
  );
}

interface ExplorerProps {
  index: DataIndex;
  teams: Teams;
}

function Explorer({ index, teams }: ExplorerProps) {
  const theme = THEMES[useThemeName()];
  const [year, setYear] = useState(index.defaultSeason);
  const [wantedPoll, setWantedPoll] = useState<PollKey>('ap');
  /** null = every ranked team. Kept across seasons; ignored when the poll is that small or smaller. */
  const [topN, setTopN] = useState<number | null>(null);
  /** Range is tied to one season + poll; any other key means "full range". */
  const [range, setRange] = useState<{ key: string; start: number; end: number } | null>(null);

  const { season, loading, error } = useSeason(year);
  const summary = index.seasons.find((s) => s.year === year);

  const pollKey = season ? effectivePoll(season, wantedPoll) : null;
  const poll = season && pollKey ? season.polls[pollKey] : undefined;
  const rangeKey = season && pollKey ? `${season.year}-${pollKey}` : '';
  const lastIndex = poll ? poll.releases.length - 1 : 0;
  const [start, end] = range && range.key === rangeKey ? [range.start, range.end] : [0, lastIndex];

  const pollSize = poll ? maxPollSize(poll) : 25;
  const activeTopN = topN != null && topN < pollSize ? topN : null;

  const allSeries = useMemo(() => (poll ? pollToSeries(poll, teams, theme) : []), [poll, teams, theme]);
  const series = useMemo(() => filterSeries(allSeries, start, end, activeTopN), [allSeries, start, end, activeTopN]);
  const releases = poll ? poll.releases.slice(start, end + 1) : [];

  const pollOptions: SegmentOption[] = POLL_ORDER.map((p) => {
    const available = Boolean(summary?.polls[p]);
    return {
      value: p,
      label: SHORT_POLL_NAMES[p],
      disabled: !available,
      title: available ? index.polls[p] : `No ${index.polls[p]} data for ${year} (available from ${POLL_FIRST_SEASON[p]})`,
    };
  });

  const topNOptions: SegmentOption[] = [
    { value: 'all', label: `Top ${pollSize}` },
    ...TOP_N_CHOICES.filter((n) => n < pollSize).map((n) => ({ value: String(n), label: `Top ${n}` })),
  ];

  // The AP poll was a Top 20 or Top 10 in older seasons; name it by its real size.
  const pollName = pollKey === 'ap' ? `AP Top ${pollSize}` : pollKey ? index.polls[pollKey] : '';
  const shownYear = season?.year ?? year;

  return (
    <main className="app">
      <header className="app-header">
        <h1>
          {shownYear} {pollName}
        </h1>
        {poll && (
          <p>
            {series.length} teams{activeTopN ? ` that reached the top ${activeTopN}` : ''}, {releases[0]?.label} to{' '}
            {releases.at(-1)?.label}. Faint dashed lines are teams outside the poll.
          </p>
        )}
      </header>

      <div className="controls">
        <label className="control">
          <span className="control-label">Season</span>
          <select value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {[...index.seasons].reverse().map((s) => (
              <option key={s.year} value={s.year}>
                {s.year}
                {s.inProgress ? ' (in progress)' : ''}
              </option>
            ))}
          </select>
        </label>

        <SegmentedControl
          label="Poll"
          options={pollOptions}
          value={pollKey ?? wantedPoll}
          onChange={(v) => setWantedPoll(v as PollKey)}
        />

        {poll && (
          <RangeSlider
            label="Weeks"
            steps={poll.releases.map((r) => r.label)}
            value={[start, end]}
            onChange={([s, e]) => setRange({ key: rangeKey, start: s, end: e })}
          />
        )}

        <SegmentedControl
          label="Show"
          options={topNOptions}
          value={activeTopN == null ? 'all' : String(activeTopN)}
          onChange={(v) => setTopN(v === 'all' ? null : Number(v))}
        />
      </div>

      {error && <p className="status">{error}</p>}
      {!season && !error && <p className="status">Loading…</p>}
      {season && !poll && <p className="status">No poll data for {season.year}.</p>}
      {poll && (
        <div className={loading ? 'chart-frame stale' : 'chart-frame'} aria-busy={loading}>
          <BumpChart
            columns={releases.map((r) => r.label)}
            emphasizedColumns={releases.flatMap((r, i) => (r.isFinal ? [i] : []))}
            maxRank={Math.max(...releases.map((r) => r.pollSize))}
            series={series}
            ariaLabel={`${shownYear} ${pollName} rankings, ${releases[0]?.label} to ${releases.at(-1)?.label}, ${series.length} teams`}
          />
        </div>
      )}
    </main>
  );
}
