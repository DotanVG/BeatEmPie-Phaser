import {
  GAME_VERSION_PATTERN,
  LIMITS,
  isoWeekKey,
  nicknameProblem,
  rejectScore,
} from '../../src/leaderboard/rules.ts';
import { clientIp, json } from './http.ts';
import type { LbStore } from './store.ts';
import { ipHash, readToken, signToken } from './token.ts';

export interface HandlerDeps {
  store: LbStore;
  secret: string;
  now: () => number;
  /** `prod:` or `preview:`. Applied to every Redis key. */
  prefix: string;
}

interface StoredEntry {
  id: string;
  nickname: string;
  score: number;
  victory: boolean;
  elapsedMs: number;
  version: string;
  at: number;
}

function key(deps: HandlerDeps, name: string): string {
  return `${deps.prefix}${name}`;
}

function weekKey(deps: HandlerDeps, nowMs: number): string {
  return key(deps, `lb:week:${isoWeekKey(nowMs)}`);
}

/** Counts one hit per key in a single round trip; true where the key is within `limit`. */
async function allow(store: LbStore, keys: string[], limit: number): Promise<boolean[]> {
  const results = await store.batch(keys.flatMap((key) => [
    { op: 'incr' as const, key },
    // NX starts the window on the first hit only, so a busy key still resets.
    { op: 'expire' as const, key, seconds: LIMITS.rateWindowSeconds, nx: true },
  ]));
  return keys.map((_, i) => Number(results[i * 2]) <= limit);
}

function rateLimited(): Response {
  return json(429, { error: 'rate' }, { 'retry-after': String(LIMITS.rateWindowSeconds) });
}

function normalized(nickname: string): string {
  return nickname.trim().normalize('NFKC').toLowerCase();
}

function entryField(member: string, score: number): string {
  return `${member}:${score}`;
}

function parseStored(raw: string): StoredEntry | null {
  try {
    const value = JSON.parse(raw) as Partial<StoredEntry>;
    if (!value || typeof value.id !== 'string') return null;
    if (typeof value.nickname !== 'string' || typeof value.score !== 'number') return null;
    if (typeof value.victory !== 'boolean' || typeof value.elapsedMs !== 'number') return null;
    if (typeof value.version !== 'string' || typeof value.at !== 'number') return null;
    return value as StoredEntry;
  } catch {
    return null;
  }
}

async function readBoard(store: LbStore, key: string): Promise<StoredEntry[]> {
  // The old set stays bounded at 50. Keep it separate so even an unlisted legacy
  // personal best remains readable without scanning an unbounded current index.
  const [legacy, current] = await Promise.all([
    store.zrangeWithScores(key, 0, LIMITS.boardSize - 1),
    store.zrangeWithScores(`${key}:best`, 0, LIMITS.boardSize - 1),
  ]);
  const details = await store.hmget(`${key}:entries`, current.map((row) => entryField(row.member, row.score)));
  const entries = legacy.map((row) => parseStored(row.member)).filter((row) => row != null);
  details.forEach((raw) => {
    const entry = raw ? parseStored(raw) : null;
    if (entry) entries.push(entry);
  });
  const best = new Map<string, StoredEntry>();
  for (const entry of entries.sort((a, b) => b.score - a.score || a.at - b.at)) {
    const nick = normalized(entry.nickname);
    if (!best.has(nick)) best.set(nick, entry);
  }
  return [...best.values()];
}

function publicEntry(entry: StoredEntry, rank: number) {
  return {
    rank,
    nickname: entry.nickname,
    score: entry.score,
    victory: entry.victory,
    elapsedMs: entry.elapsedMs,
    version: entry.version,
    at: entry.at,
  };
}

export async function handleStart(request: Request, deps: HandlerDeps): Promise<Response> {
  if (request.method !== 'POST') return json(405, { error: 'method' }, { allow: 'POST' });
  const ip = await ipHash(deps.secret, clientIp(request));
  const [ok] = await allow(deps.store, [key(deps, `rl:start:${ip}`)], LIMITS.startsPerMinute);
  if (!ok) return rateLimited();
  const runId = crypto.randomUUID();
  const issuedAt = deps.now();
  await deps.store.set(key(deps, `run:${runId}`), `v1:${issuedAt}`, LIMITS.runTtlSeconds);
  const token = await signToken(deps.secret, runId, issuedAt);
  return json(200, { token });
}

type SubmitBody = {
  token?: unknown;
  nickname?: unknown;
  score?: unknown;
  victory?: unknown;
  version?: unknown;
};

const SUBMIT_BODY_BYTES = 2048;

async function readSubmitBody(request: Request): Promise<string | null> {
  if (!request.body) return '';
  const reader = request.body.getReader();
  const bytes = new Uint8Array(SUBMIT_BODY_BYTES);
  let used = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return new TextDecoder().decode(bytes.subarray(0, used));
      if (value.byteLength > bytes.length - used) {
        // Signal cancellation without letting a slow source hold the response.
        void reader.cancel().catch(() => {});
        return null;
      }
      bytes.set(value, used);
      used += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
}

/**
 * Fast path: three storage round trips per save (both rate limits, claim the run,
 * write both boards). Validation that needs no storage runs before any of them,
 * but its errors are still returned after the IP limit, in the original order.
 */
export async function handleSubmit(request: Request, deps: HandlerDeps): Promise<Response> {
  if (request.method !== 'POST') return json(405, { error: 'method' }, { allow: 'POST' });
  const [ip, raw] = await Promise.all([ipHash(deps.secret, clientIp(request)), readSubmitBody(request)]);
  let body: SubmitBody | null = null;
  if (raw !== null) {
    try {
      body = JSON.parse(raw) as SubmitBody;
    } catch {
      body = null;
    }
  }
  const parsed = body && typeof body.token === 'string' && body.token.length > 0
    ? await readToken(deps.secret, body.token)
    : null;

  const limits = [key(deps, `rl:submit:${ip}`)];
  if (parsed) limits.push(key(deps, `rl:submit:run:${parsed.runId}`));
  const [ipOk, runOk] = await allow(deps.store, limits, LIMITS.submitsPerMinute);
  if (!ipOk) return rateLimited();
  if (!body) return json(400, { error: 'body' });
  if (!parsed) return json(401, { error: 'token' });
  if (!runOk) return rateLimited();

  if (typeof body.nickname !== 'string') return json(400, { error: 'nickname' });
  const nickname = body.nickname.trim();
  const nameProblem = nicknameProblem(nickname);
  if (nameProblem) return json(400, { error: nameProblem === 'blocked' ? 'nickname' : nameProblem });
  if (typeof body.score !== 'number' || typeof body.victory !== 'boolean') return json(400, { error: 'score' });
  if (typeof body.version !== 'string' || body.version.length > 16 || !GAME_VERSION_PATTERN.test(body.version)) {
    return json(400, { error: 'version' });
  }

  const now = deps.now();
  if (now < parsed.issuedAt) return json(400, { error: 'elapsed' });
  const elapsedMs = now - parsed.issuedAt;
  if (elapsedMs > LIMITS.runTtlSeconds * 1000) {
    await deps.store.getdel(key(deps, `run:${parsed.runId}`));
    return json(401, { error: 'token' });
  }
  const scoreProblem = rejectScore({ score: body.score, victory: body.victory, elapsedMs });
  if (scoreProblem) return json(400, { error: scoreProblem });

  const runKey = key(deps, `run:${parsed.runId}`);
  const stored = await deps.store.getdel(runKey);
  if (stored !== `v1:${parsed.issuedAt}`) return json(409, { error: 'used' });

  const entry: StoredEntry = {
    id: crypto.randomUUID(),
    nickname,
    score: body.score,
    victory: body.victory,
    elapsedMs,
    version: body.version,
    at: now,
  };
  const member = `n:${normalized(nickname)}`;
  const week = weekKey(deps, now);
  const allTimeKey = key(deps, 'lb:all');
  try {
    await deps.store.batch([
      ...[allTimeKey, week].flatMap((board) => [
        // Score-addressed metadata cannot be overwritten by a slower, lower submit.
        // The batch keeps order, so index readers never observe an incomplete row.
        { op: 'hset' as const, key: `${board}:entries`, field: entryField(member, entry.score), value: JSON.stringify(entry) },
        { op: 'zadd' as const, key: `${board}:best`, score: entry.score, member, gt: true },
      ]),
      ...[week, `${week}:best`, `${week}:entries`].map((name) => (
        { op: 'expire' as const, key: name, seconds: LIMITS.weekTtlSeconds }
      )),
    ]);
  } catch (error) {
    // Keep this run retryable if storage fails after GETDEL, including partial writes.
    await deps.store.set(runKey, stored, Math.max(1, LIMITS.runTtlSeconds - Math.floor(elapsedMs / 1000)));
    throw error;
  }
  // Rank/listed are read by the client after acknowledgement, never on this path.
  return json(200, { ok: true });
}

export async function handleBoard(request: Request, deps: HandlerDeps): Promise<Response> {
  if (request.method !== 'GET') return json(405, { error: 'method' }, { allow: 'GET' });
  const params = new URL(request.url).searchParams;
  const range = params.get('range') ?? 'all';
  if (range !== 'all' && range !== 'week') return json(400, { error: 'range' });
  const nickname = params.get('nickname');
  if (nickname != null && nicknameProblem(nickname)) return json(400, { error: 'nickname' });
  const now = deps.now();
  const boardKey = range === 'week' ? weekKey(deps, now) : key(deps, 'lb:all');
  // Optional post-ack lookup also distinguishes a personal best outside the top 50.
  const [entries, ownScore] = await Promise.all([
    readBoard(deps.store, boardKey),
    nickname == null ? null : deps.store.zscore(`${boardKey}:best`, `n:${normalized(nickname)}`),
  ]);
  const ownEntry = nickname == null ? null : entries.find((entry) => normalized(entry.nickname) === normalized(nickname));
  const best = ownScore == null && !ownEntry ? null : Math.max(ownScore ?? 0, ownEntry?.score ?? 0);
  return json(
    200,
    {
      range,
      ...(nickname == null ? {} : { best }),
      ...(range === 'week' ? { week: isoWeekKey(now) } : {}),
      entries: entries.slice(0, LIMITS.boardSize).map((entry, index) => publicEntry(entry, index + 1)),
    },
    { 'cache-control': 'public, s-maxage=10, max-age=10' },
  );
}
