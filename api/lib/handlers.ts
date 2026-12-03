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

async function allow(store: LbStore, key: string, limit: number): Promise<boolean> {
  const count = await store.incr(key);
  const ttl = await store.pttl(key);
  if (ttl < 0) await store.expire(key, LIMITS.rateWindowSeconds);
  return count <= limit;
}

async function keepTop(store: LbStore, key: string): Promise<void> {
  const count = await store.zcard(key);
  if (count > LIMITS.boardSize) {
    await store.zremrangebyrank(key, 0, count - LIMITS.boardSize - 1);
  }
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
  const rows = await store.zrange(key, 0, LIMITS.boardSize - 1);
  const entries: StoredEntry[] = [];
  for (const row of rows) {
    const parsed = parseStored(row);
    if (parsed) entries.push(parsed);
  }
  return entries;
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
  if (!(await allow(deps.store, key(deps, `rl:start:${ip}`), LIMITS.startsPerMinute))) {
    return json(429, { error: 'rate' }, { 'retry-after': String(LIMITS.rateWindowSeconds) });
  }
  const runId = crypto.randomUUID();
  const issuedAt = deps.now();
  await deps.store.set(key(deps, `run:${runId}`), `v1:${issuedAt}`, LIMITS.runTtlSeconds);
  const token = await signToken(deps.secret, runId, issuedAt);
  return json(200, { token });
}

export async function handleSubmit(request: Request, deps: HandlerDeps): Promise<Response> {
  if (request.method !== 'POST') return json(405, { error: 'method' }, { allow: 'POST' });
  const ip = await ipHash(deps.secret, clientIp(request));
  if (!(await allow(deps.store, key(deps, `rl:submit:${ip}`), LIMITS.submitsPerMinute))) {
    return json(429, { error: 'rate' }, { 'retry-after': String(LIMITS.rateWindowSeconds) });
  }

  const raw = await request.text();
  if (raw.length > 2048) return json(400, { error: 'body' });
  let body: {
    token?: unknown;
    nickname?: unknown;
    score?: unknown;
    victory?: unknown;
    version?: unknown;
  };
  try {
    body = JSON.parse(raw) as typeof body;
  } catch {
    return json(400, { error: 'body' });
  }

  if (typeof body.token !== 'string' || body.token.length === 0) return json(401, { error: 'token' });
  const parsed = await readToken(deps.secret, body.token);
  if (!parsed) return json(401, { error: 'token' });

  if (!(await allow(deps.store, key(deps, `rl:submit:run:${parsed.runId}`), LIMITS.submitsPerMinute))) {
    return json(429, { error: 'rate' }, { 'retry-after': String(LIMITS.rateWindowSeconds) });
  }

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
  const member = JSON.stringify(entry);
  const week = weekKey(deps, now);
  const allTimeKey = key(deps, 'lb:all');
  await deps.store.zadd(allTimeKey, entry.score, member);
  await deps.store.zadd(week, entry.score, member);
  await deps.store.expire(week, LIMITS.weekTtlSeconds);
  await keepTop(deps.store, allTimeKey);
  await keepTop(deps.store, week);

  const [allTime, weekly] = await Promise.all([
    readBoard(deps.store, allTimeKey),
    readBoard(deps.store, week),
  ]);
  const listed = allTime.some((row) => row.id === entry.id) || weekly.some((row) => row.id === entry.id);
  return json(200, { ok: true, listed });
}

export async function handleBoard(request: Request, deps: HandlerDeps): Promise<Response> {
  if (request.method !== 'GET') return json(405, { error: 'method' }, { allow: 'GET' });
  const range = new URL(request.url).searchParams.get('range') ?? 'all';
  if (range !== 'all' && range !== 'week') return json(400, { error: 'range' });
  const now = deps.now();
  const boardKey = range === 'week' ? weekKey(deps, now) : key(deps, 'lb:all');
  const entries = await readBoard(deps.store, boardKey);
  return json(
    200,
    {
      range,
      ...(range === 'week' ? { week: isoWeekKey(now) } : {}),
      entries: entries.map((entry, index) => publicEntry(entry, index + 1)),
    },
    { 'cache-control': 'public, s-maxage=10, max-age=10' },
  );
}
