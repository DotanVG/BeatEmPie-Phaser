import { GAME_VERSION, nicknameProblem } from './rules.ts';

const NICK_KEY = 'beatempie.nickname.v1';

export const COPY = {
  offline: 'Leaderboard is offline. Your score stays on this device.',
  saved: 'Saved to the leaderboard.',
  savedOutside: 'Saved. Not in the top 50.',
  nickChars: 'Use 3–16 letters, digits, spaces, _ or -.',
  nickBlocked: "That name isn't allowed.",
  rejected: "That run couldn't be saved.",
  rate: 'Too many tries. Wait a minute.',
} as const;

export interface SubmitResult {
  ok: boolean;
  message: string;
  burnToken?: boolean;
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

let generation = 0;
let token: string | null = null;
let pending: Promise<string | null> = Promise.resolve(null);
let finished: { score: number; victory: boolean } | null = null;
let accepted: SubmitResult | null = null;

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
  const gen = ++generation;
  token = null;
  finished = null;
  accepted = null;
  pending = requestToken(gen);
}

export function rememberFinishedRun(score: number, victory: boolean): void {
  finished = { score, victory };
}

export function currentRunToken(): string | null {
  return token;
}

async function requestToken(gen: number): Promise<string | null> {
  try {
    const res = await fetch('/api/run/start', { method: 'POST' });
    if (!res.ok) return null;
    const body = (await res.json()) as { token?: unknown };
    if (gen !== generation) return token;
    token = typeof body.token === 'string' ? body.token : null;
    return token;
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
  if (!opts.token) return { ok: false, message: COPY.offline };
  try {
    const res = await (opts.fetchImpl ?? fetch)('/api/leaderboard/submit', {
      method: 'POST',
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
    try {
      const body = (await res.json()) as { error?: unknown; listed?: unknown };
      if (typeof body.error === 'string') error = body.error;
      if (typeof body.listed === 'boolean') listed = body.listed;
    } catch {
      /* non-JSON body */
    }
    return messageForSubmit(res.status, error, listed);
  } catch {
    return { ok: false, message: COPY.offline };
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
  return { ok: false, message: COPY.offline };
}

/** Submit the finished run. Uses the score captured at finalize, not a typed score. */
export async function submitNickname(nickname: string): Promise<SubmitResult> {
  if (accepted?.ok) return accepted;
  const problem = nicknameProblem(nickname);
  if (!problem) saveNickname(nickname.trim());
  const runToken = token ?? (await withTimeout(pending, 8000).catch(() => null));
  const run = finished;
  if (!run) return { ok: false, message: COPY.offline };
  const result = await submitWith({
    nickname,
    score: run.score,
    victory: run.victory,
    token: runToken,
  });
  if (result.burnToken) {
    token = null;
    pending = Promise.resolve(null);
  }
  if (result.ok) accepted = result;
  return result;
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
  opts?: { fresh?: boolean; fetchImpl?: typeof fetch },
): Promise<{ ok: true; entries: BoardEntry[] } | { ok: false }> {
  try {
    const query = new URLSearchParams({ range });
    if (opts?.fresh) query.set('fresh', String(Date.now()));
    const res = await (opts?.fetchImpl ?? fetch)(`/api/leaderboard?${query}`, {
      cache: opts?.fresh ? 'no-store' : 'default',
    });
    if (!res.ok) return { ok: false };
    const body = (await res.json()) as { entries?: unknown };
    if (!body || !Array.isArray(body.entries)) return { ok: false };
    return { ok: true, entries: body.entries.filter(isEntry).slice(0, 50) };
  } catch {
    return { ok: false };
  }
}
