import type { DataIndex, History, Season, Teams } from './types';

async function fetchJson<T>(path: string): Promise<T> {
  const res = await fetch(`${import.meta.env.BASE_URL}data/${path}`);
  if (!res.ok) throw new Error(`Couldn't load ${path} (${res.status})`);
  return res.json() as Promise<T>;
}

export const loadIndex = () => fetchJson<DataIndex>('index.json');
export const loadTeams = () => fetchJson<Teams>('teams.json');
export const loadSeason = (year: number) => fetchJson<Season>(`seasons/${year}.json`);
export const loadHistory = () => fetchJson<History>('history.json');
