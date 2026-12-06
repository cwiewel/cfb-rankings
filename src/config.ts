import type { PollKey } from './data/types';

/** Settings shared by the season and multi-season tabs. */
export const POLL_ORDER: PollKey[] = ['ap', 'coaches', 'cfp'];
export const SHORT_POLL_NAMES: Record<PollKey, string> = { ap: 'AP', coaches: 'Coaches', cfp: 'CFP' };
/** First season CFBD has each poll; used to explain disabled options. */
export const POLL_FIRST_SEASON: Record<PollKey, number> = { ap: 1936, coaches: 2001, cfp: 2014 };
export const TOP_N_CHOICES = [15, 10, 5];
export const MAX_HIGHLIGHTS = 3;
/** Below this width the controls move into a drawer. */
export const NARROW_QUERY = '(max-width: 719px)';

/** A conference as shown in filters: "FBS Independents" reads as "Independents". */
export const conferenceName = (c: string) => c.replace(/^FBS /, '');
