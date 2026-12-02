import { useEffect, useState } from 'react';
import { loadHistory, loadIndex, loadSeason, loadTeams } from './load';
import type { DataIndex, History, Season, Teams } from './types';

/** Loads the season index and the teams table once. */
export function useStaticData() {
  const [state, setState] = useState<{ index: DataIndex; teams: Teams } | { error: string } | null>(null);
  useEffect(() => {
    Promise.all([loadIndex(), loadTeams()]).then(
      ([index, teams]) => setState({ index, teams }),
      (err: Error) => setState({ error: err.message }),
    );
  }, []);
  return state;
}

const seasonCache = new Map<number, Promise<Season>>();

function getSeason(year: number): Promise<Season> {
  let promise = seasonCache.get(year);
  if (!promise) {
    promise = loadSeason(year);
    seasonCache.set(year, promise);
    promise.catch(() => seasonCache.delete(year));
  }
  return promise;
}

export interface SeasonState {
  /** The most recently loaded season. Kept while the next one loads, so the chart holds its frame. */
  season: Season | null;
  loading: boolean;
  error: string | null;
}

/** Loads (and caches) one season's file. */
export function useSeason(year: number | null): SeasonState {
  const [state, setState] = useState<SeasonState>({ season: null, loading: false, error: null });

  useEffect(() => {
    if (year == null) return;
    let cancelled = false;
    setState((s) => ({ ...s, loading: true, error: null }));
    getSeason(year).then(
      (season) => !cancelled && setState({ season, loading: false, error: null }),
      (err: Error) => !cancelled && setState((s) => ({ ...s, loading: false, error: err.message })),
    );
    return () => {
      cancelled = true;
    };
  }, [year]);

  return state;
}

let historyPromise: Promise<History> | null = null;

/** Loads history.json (final ranks by season) once, the first time the multi-season tab opens. */
export function useHistory(): History | { error: string } | null {
  const [state, setState] = useState<History | { error: string } | null>(null);
  useEffect(() => {
    let cancelled = false;
    historyPromise ??= loadHistory();
    historyPromise.then(
      (history) => !cancelled && setState(history),
      (err: Error) => {
        historyPromise = null;
        if (!cancelled) setState({ error: err.message });
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);
  return state;
}
