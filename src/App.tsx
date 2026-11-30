import { useEffect, useMemo, useState } from 'react';
import { BumpChart } from './chart/BumpChart';
import { loadSeason, loadTeams } from './data/load';
import type { PollKey, Season, Teams } from './data/types';
import { maxPollSize, pollToSeries } from './lib/pollToSeries';
import { THEMES, useThemeName } from './theme';

const POLL_NAMES: Record<PollKey, string> = { ap: 'AP Top 25', coaches: 'Coaches Poll', cfp: 'CFP Rankings' };

// Milestone 2: a fixed season and poll. `?year=2025&poll=cfp` overrides them
// for checking other seasons until the pickers land in Milestone 3.
const params = new URLSearchParams(window.location.search);
const YEAR = Number(params.get('year')) || 2007;
const POLL: PollKey = (['ap', 'coaches', 'cfp'] as const).find((p) => p === params.get('poll')) ?? 'ap';

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; season: Season; teams: Teams };

export function App() {
  const [state, setState] = useState<State>({ status: 'loading' });
  const theme = THEMES[useThemeName()];

  useEffect(() => {
    Promise.all([loadSeason(YEAR), loadTeams()])
      .then(([season, teams]) => setState({ status: 'ready', season, teams }))
      .catch((err: Error) => setState({ status: 'error', message: err.message }));
  }, []);

  const poll = state.status === 'ready' ? state.season.polls[POLL] : undefined;
  const series = useMemo(
    () => (poll && state.status === 'ready' ? pollToSeries(poll, state.teams, theme) : []),
    [poll, state, theme],
  );

  return (
    <main className="app">
      <header className="app-header">
        <h1>
          {YEAR} {POLL_NAMES[POLL]}
        </h1>
        <p>Weekly poll rankings. Faint dashed lines are teams outside the poll.</p>
      </header>

      {state.status === 'loading' && <p className="status">Loading…</p>}
      {state.status === 'error' && <p className="status">{state.message}</p>}
      {state.status === 'ready' && !poll && (
        <p className="status">
          No {POLL_NAMES[POLL]} data for {YEAR}.
        </p>
      )}
      {poll && (
        <BumpChart
          columns={poll.releases.map((r) => r.label)}
          emphasizedColumns={poll.releases.filter((r) => r.isFinal).map((r) => r.index)}
          maxRank={maxPollSize(poll)}
          series={series}
          ariaLabel={`${YEAR} ${POLL_NAMES[POLL]} rankings by week, ${series.length} teams`}
        />
      )}
    </main>
  );
}
