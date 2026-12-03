/**
 * Shared leaderboard rules. The server is authoritative; the client uses the
 * same checks so a bad nickname fails before a request. Elapsed time is never
 * decided here — the server passes its own measurement.
 */

export const GAME_VERSION = '1.0.0';

export const LIMITS = {
  maxScore: 70_000,
  minElapsedMs: 14_000,
  minVictoryElapsedMs: 65_000,
  maxPointsPerSecond: 2000,
  /** A run token older than this is dead. Longer fights cannot be submitted. */
  runTtlSeconds: 2 * 60 * 60,
  weekTtlSeconds: 15 * 24 * 60 * 60,
  startsPerMinute: 10,
  submitsPerMinute: 5,
  rateWindowSeconds: 60,
  boardSize: 50,
} as const;

export const GAME_VERSION_PATTERN = /^\d+\.\d+\.\d+$/;

/** Lowercased, space-stripped fragments. Contains-check, so keep these distinctive. */
const BLOCKLIST = [
  'fuck',
  'shit',
  'bitch',
  'cunt',
  'nigger',
  'nigga',
  'faggot',
  'retard',
  'slut',
  'whore',
  'asshole',
  'porn',
  'hitler',
  'nazi',
  'זין',
  'זונה',
  'שרמוטה',
  'מניאק',
  'מנייאק',
  'חרא',
  'כוסאמק',
  'כוסעמק',
  'בןזונה',
  'מזדיין',
  'נאצי',
  'היטלר',
];

export type NicknameProblem = 'length' | 'chars' | 'blocked';
export type ScoreProblem = 'score' | 'elapsed' | 'victory' | 'rate';

export function nicknameProblem(raw: string): NicknameProblem | null {
  if (typeof raw !== 'string') return 'chars';
  const name = raw.trim();
  if (name.length < 3 || name.length > 16) return 'length';
  if (!/^[A-Za-z0-9\u05D0-\u05EA _-]+$/.test(name)) return 'chars';
  const folded = name.normalize('NFKC').toLowerCase().replace(/[\s_-]+/g, '');
  if (BLOCKLIST.some((word) => folded.includes(word))) return 'blocked';
  return null;
}

/**
 * Reject impossible runs. `elapsedMs` is server time from token issue to submit.
 * A rate of exactly `maxPointsPerSecond` is allowed.
 */
export function rejectScore(input: {
  score: number;
  victory: boolean;
  elapsedMs: number;
}): ScoreProblem | null {
  if (!Number.isSafeInteger(input.score) || input.score < 0 || input.score > LIMITS.maxScore) {
    return 'score';
  }
  if (!Number.isSafeInteger(input.elapsedMs) || input.elapsedMs < LIMITS.minElapsedMs) {
    return 'elapsed';
  }
  if (input.victory && input.elapsedMs < LIMITS.minVictoryElapsedMs) return 'victory';
  if (input.score * 1000 > LIMITS.maxPointsPerSecond * input.elapsedMs) return 'rate';
  return null;
}

/** ISO week of `nowMs`, UTC, as `2026-W01`. The year is the ISO week-year. */
export function isoWeekKey(nowMs: number): string {
  const date = new Date(nowMs);
  const utc = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}
