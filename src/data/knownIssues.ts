import type { PollKey } from './types';

/**
 * Known gaps and errors in the CFBD source data, shown above the chart for the
 * affected season and poll. Details in docs/DATA_NOTES.md ("Known data issues").
 * We show a note rather than hand-patching the data.
 */
const MISSING_2007 =
  'The poll released Dec 2 (after conference championship games) is missing from the source data, so Week 14 goes straight to the Final.';
const BAD_2001_FINAL =
  'The source data’s Final is a copy of the last pre-bowl poll; the real post-bowl final is missing. Weeks 4, 5, and 9 are also missing.';

export const KNOWN_ISSUES: Partial<Record<`${number}-${PollKey}`, string>> = {
  '2007-ap': MISSING_2007,
  '2007-coaches': MISSING_2007,
  '2001-ap': BAD_2001_FINAL,
  '2001-coaches': BAD_2001_FINAL,
  '1978-ap': 'Week 13 and Week 14 are identical in the source data; one is probably a duplicate.',
  '2013-coaches': 'Week 6 and Week 7 are identical in the source data; one is probably a duplicate.',
};
