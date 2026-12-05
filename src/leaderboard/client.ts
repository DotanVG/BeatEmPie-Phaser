import { GAME_VERSION, nicknameProblem } from './rules.ts';
import { ScoreSave } from './saveState.ts';
import { saveCopy } from './copy.ts';

const NICK_KEY = 'beatempie.nickname.v1';

export const COPY = {
  offline: 'Leaderboard is offline. Your score stays on this device.',
  saved: 'Saved to the leaderboard.',
  savedOutside: saveCopy['save.notlisted'],
  nickChars: 'Use 3–16 letters, digits, spaces, _ or -.',
  nickBlocked: "That name isn't allowed.",
  rejected: "That run couldn't be saved.",
  rate: 'Too many tries. Wait a minute.',
} as const;

export interface SubmitResult {
  ok: boolean;
  message: string;
  burnToken?: boolean;
  offline?: boolean;
  /** Local retry action for a retained run; never part of server JSON. */
  retry?: () => Promise<SubmitResult>;
}

export interface BoardEntry {
  rank: number;
  nickname: string;
  score: number;
  victory: boolean;
  elapsedMs: number;
  version: string;
  at: number;
}

interface Run {
  id: string;
  token: string | null;
  pending: Promise<string | null>;
  finished: { score: number; victory: boolean } | null;
  accepted: SubmitResult | null;
  submitting?: Promise<SubmitResult>;
  save?: ScoreSave;
}
let current: Run = { id: crypto.randomUUID(), token: null, pending: Promise.resolve(null), finished: null, accepted: null };
const PENDING_KEY = 'beatempie.pending-scores.v1';
interface PendingScore {
  id: string;
  nickname: string;
  score: number;
  victory: boolean;
  token: string | null;
  autoRetried: boolean;
}

function pendingScores(): PendingScore[] {
  try {
    const values: unknown = JSON.parse(localStorage.getItem(PENDING_KEY) ?? '[]');
    if (!Array.isArray(values)) return [];
    return values.filter((v): v is PendingScore => v && typeof v.id === 'string' && typeof v.nickname === 'string'
      && Number.isSafeInteger(v.score) && v.score > 0 && typeof v.victory === 'boolean'
      && (typeof v.token === 'string' || v.token === null) && typeof v.autoRetried === 'boolean');
  } catch { return []; }
}

function storePending(rows: PendingScore[]): void {
  try { localStorage.setItem(PENDING_KEY, JSON.stringify(rows)); } catch { /* storage unavailable */ }
}

function retainScore(row: PendingScore): void {
  const rows = pendingScores();
  const previous = rows.find((entry) => entry.id === row.id);
  storePending([...rows.filter((entry) => entry.id !== row.id), { ...row, autoRetried: previous?.autoRetried ?? false }]);
}

/** Each retained score gets one automatic attempt, persisted before the request. */
export async function retryOfflineScore(onStart?: () => void): Promise<SubmitResult | null> {
  const rows = pendingScores();
  const row = rows.find((entry) => !entry.autoRetried);
  if (!row) return null;
  row.autoRetried = true;
  storePending(rows);
  return retryPendingScore(row, onStart);
}

async function retryPendingScore(row: PendingScore, onStart?: () => void): Promise<SubmitResult> {
  onStart?.();
  const run = current;
  const matches = row.id === run.id;
  const result = await (matches ? submitRun(run, row.nickname) : submitWith(row));
  if (matches) run.save?.accept(result);
  if (result.ok) storePending(pendingScores().filter((entry) => entry.id !== row.id));
  return result.ok ? result : { ...result, retry: () => retryPendingScore(row, onStart) };
}

export function currentScoreSave(): ScoreSave | null { return current.save ?? null; }

/** Index of the single row to mark as the player's best. Ties keep the first row. */
export function ownBestIndex(
  entries: { nickname: string; score: number }[],
  nickname: string,
): number {
  const nick = nickname.trim().toLocaleLowerCase();
  if (!nick) return -1;
  let best = -1;
  let index = -1;
  entries.forEach((entry, i) => {
    if (entry.nickname.trim().toLocaleLowerCase() !== nick || entry.score <= best) return;
    best = entry.score;
    index = i;
  });
  return index;
}

export function loadNickname(): string {
  try {
    return localStorage.getItem(NICK_KEY)?.trim() ?? '';
  } catch {
    return '';
  }
}

export function saveNickname(nickname: string): void {
  try {
    localStorage.setItem(NICK_KEY, nickname);
  } catch {
    /* storage unavailable — the game still plays */
  }
}

/** Ask the server for a one-time run token. Failure never throws. */
export function beginRun(): void {
  const run: Run = { id: crypto.randomUUID(), token: null, pending: Promise.resolve(null), finished: null, accepted: null };
  current = run;
  run.pending = requestToken(run);
}

export function rememberFinishedRun(score: number, victory: boolean): void {
  current.finished = { score, victory };
  const run = current;
  current.save = new ScoreSave(score, (nickname) => submitRun(run, nickname));
}

export function currentRunToken(): string | null {
  return current.token;
}

async function requestToken(run: Run): Promise<string | null> {
  try {
    const res = await fetch('/api/run/start', { method: 'POST', signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const body = (await res.json()) as { token?: unknown };
    run.token = typeof body.token === 'string' ? body.token : null;
    return run.token;
  } catch {
    return null;
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export async function submitWith(opts: {
  nickname: string;
  score: number;
  victory: boolean;
  token: string | null;
  fetchImpl?: typeof fetch;
}): Promise<SubmitResult> {
  const problem = nicknameProblem(opts.nickname);
  if (problem === 'length' || problem === 'chars') return { ok: false, message: COPY.nickChars };
  if (problem === 'blocked') return { ok: false, message: COPY.nickBlocked };
  if (!opts.token) return { ok: false, message: COPY.offline, offline: true };
  try {
    const res = await (opts.fetchImpl ?? fetch)('/api/leaderboard/submit', {
      method: 'POST',
      signal: AbortSignal.timeout(10_000),
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        token: opts.token,
        nickname: opts.nickname.trim(),
        score: opts.score,
        victory: opts.victory,
        version: GAME_VERSION,
      }),
    });
    let error: string | undefined;
    let listed: boolean | undefined;
    let acknowledged = false;
    try {
      const body = (await res.json()) as { error?: unknown; listed?: unknown; ok?: unknown };
      acknowledged = body.ok === true;
      if (typeof body.error === 'string') error = body.error;
      if (typeof body.listed === 'boolean') listed = body.listed;
    } catch {
      /* non-JSON body */
    }
    if (res.status === 200 && !acknowledged) return { ok: false, message: COPY.offline, offline: true };
    return messageForSubmit(res.status, error, listed);
  } catch {
    return { ok: false, message: COPY.offline, offline: true };
  }
}

export function messageForSubmit(status: number, error?: string, listed?: boolean): SubmitResult {
  if (status === 200) {
    return { ok: true, message: listed === false ? COPY.savedOutside : COPY.saved, burnToken: true };
  }
  if (status === 429) return { ok: false, message: COPY.rate };
  if (status === 400 && (error === 'length' || error === 'chars')) {
    return { ok: false, message: COPY.nickChars };
  }
  if (status === 400 && (error === 'nickname' || error === 'blocked')) {
    return { ok: false, message: COPY.nickBlocked };
  }
  if (status === 400 || status === 401 || status === 409) {
    return { ok: false, message: COPY.rejected, burnToken: status !== 400 };
  }
  return { ok: false, message: COPY.offline, offline: true };
}

/** Submit the finished run. Uses the score captured at finalize, not a typed score. */
export async function submitNickname(nickname: string): Promise<SubmitResult> {
  return submitRun(current, nickname);
}

function submitRun(run: Run, nickname: string): Promise<SubmitResult> {
  if (run.accepted?.ok) return Promise.resolve(run.accepted);
  if (run.submitting) return run.submitting;
  if (nicknameProblem(nickname)) return submitWith({ nickname, score: 0, victory: false, token: null });
  run.submitting = sendRun(run, nickname).finally(() => { run.submitting = undefined; });
  return run.submitting;
}

async function sendRun(run: Run, nickname: string): Promise<SubmitResult> {
  const problem = nicknameProblem(nickname);
  if (!problem) saveNickname(nickname.trim());
  const runToken = run.token ?? (await withTimeout(run.pending, 8000).catch(() => null));
  const finished = run.finished;
  if (!finished) return { ok: false, message: COPY.offline, offline: true };
  const result = await submitWith({
    nickname,
    score: finished.score,
    victory: finished.victory,
    token: runToken,
  });
  if (result.burnToken) {
    run.token = null;
    run.pending = Promise.resolve(null);
  }
  if (result.offline) retainScore({ id: run.id, nickname: nickname.trim(), ...finished, token: runToken, autoRetried: false });
  if (result.ok) {
    run.accepted = result;
    storePending(pendingScores().filter((entry) => entry.id !== run.id));
  }
  return result;
}

/** Extra board reads happen after the submit ack, so they cannot slow the API response. */
export async function savedMessage(nickname: string, score: number): Promise<string> {
  const boards = await Promise.all([fetchBoard('all', { fresh: true, nickname }), fetchBoard('week', { fresh: true })]);
  const all = boards[0];
  if (!all.ok) return COPY.saved;
  if (all.best != null && all.best > score) return saveCopy['save.notbest'].replace('{best}', String(all.best));
  const name = nickname.trim().normalize('NFKC').toLowerCase();
  const own = all.entries.find((entry) => entry.nickname.trim().normalize('NFKC').toLowerCase() === name);
  if (own && own.score > score) return saveCopy['save.notbest'].replace('{best}', String(own.score));
  for (const board of boards) {
    if (!board.ok) continue;
    const entry = board.entries.find((entry) => entry.nickname.trim().normalize('NFKC').toLowerCase() === name);
    if (entry) return saveCopy['save.ok.rank'].replace('{rank}', String(entry.rank));
  }
  return boards.every((board) => board.ok) ? saveCopy['save.notlisted'] : COPY.saved;
}

function isEntry(value: unknown): value is BoardEntry {
  if (!value || typeof value !== 'object') return false;
  const row = value as Partial<BoardEntry>;
  return typeof row.nickname === 'string'
    && typeof row.score === 'number'
    && Number.isFinite(row.score)
    && typeof row.victory === 'boolean'
    && typeof row.rank === 'number';
}

export async function fetchBoard(
  range: 'all' | 'week',
  opts?: { fresh?: boolean; nickname?: string; fetchImpl?: typeof fetch },
): Promise<{ ok: true; entries: BoardEntry[]; best?: number } | { ok: false }> {
  try {
    const query = new URLSearchParams({ range });
    if (opts?.fresh) query.set('fresh', String(Date.now()));
    if (opts?.nickname) query.set('nickname', opts.nickname);
    const res = await (opts?.fetchImpl ?? fetch)(`/api/leaderboard?${query}`, {
      cache: opts?.fresh ? 'no-store' : 'default',
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return { ok: false };
    const body = (await res.json()) as { entries?: unknown; best?: unknown };
    if (!body || !Array.isArray(body.entries)) return { ok: false };
    return { ok: true, entries: body.entries.filter(isEntry).slice(0, 50),
      ...(typeof body.best === 'number' && Number.isSafeInteger(body.best) && body.best >= 0 ? { best: body.best } : {}) };
  } catch {
    return { ok: false };
  }
}
