import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { TextEncoder } from 'node:util';
import { ReadableStream } from 'node:stream/web';

import {
  GAME_VERSION,
  LIMITS,
  isoWeekKey,
  nicknameProblem,
  rejectScore,
} from '../src/leaderboard/rules.ts';
import { COPY, beginRun, currentRunToken, messageForSubmit, ownBestIndex, rememberFinishedRun, submitNickname, submitWith } from '../src/leaderboard/client.ts';
import { MemoryStore } from '../api/_lib/memory.ts';
import { keyPrefix } from '../api/_lib/prefix.ts';
import { deriveSigningSecret, readToken, signToken } from '../api/_lib/token.ts';
import { handleBoard, handleStart, handleSubmit } from '../api/_lib/handlers.ts';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function world(ip = '203.0.113.10') {
  let now = Date.UTC(2026, 0, 1, 12, 0, 0);
  const store = new MemoryStore(() => now);
  const deps = { store, secret: 'test-secret', now: () => now, prefix: 'preview:' };
  const post = (pathname, body, extra = {}) => new Request(`https://game.test${pathname}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-real-ip': extra.ip ?? ip,
      ...extra.headers,
    },
    body: body == null ? undefined : JSON.stringify(body),
  });
  return {
    deps,
    store,
    advance(ms) { now += ms; },
    async start(extra) {
      const res = await handleStart(post('/api/run/start', null, extra), deps);
      const body = await res.json();
      return { status: res.status, ...body, headers: res.headers };
    },
    async submit(token, fields = {}, extra) {
      const res = await handleSubmit(post('/api/leaderboard/submit', {
        token,
        nickname: 'Pie',
        score: 100,
        victory: false,
        version: GAME_VERSION,
        ...fields,
      }, extra), deps);
      return { status: res.status, body: await res.json(), headers: res.headers };
    },
    async board(range = 'all') {
      const res = await handleBoard(new Request(`https://game.test/api/leaderboard?range=${range}`, {
        headers: { 'x-real-ip': ip },
      }), deps);
      return { status: res.status, body: await res.json(), headers: res.headers };
    },
  };
}

test('nickname allows Hebrew and English and blocks a small list', () => {
  assert.equal(nicknameProblem('Pie'), null);
  assert.equal(nicknameProblem('  שלום  '), null);
  assert.equal(nicknameProblem('Shushki_1'), null);
  assert.equal(nicknameProblem('classic'), null);
  assert.equal(nicknameProblem('ab'), 'length');
  assert.equal(nicknameProblem('a'.repeat(17)), 'length');
  assert.equal(nicknameProblem('hi!'), 'chars');
  assert.equal(nicknameProblem('xxFuckyy'), 'blocked');
  assert.equal(nicknameProblem('בן זונה'), 'blocked');
  assert.equal(nicknameProblem('שרמוטה'), 'blocked');
});

test('score rejects use server elapsed and allow the exact rate cap', () => {
  assert.equal(rejectScore({ score: 70_001, victory: false, elapsedMs: 80_000 }), 'score');
  assert.equal(rejectScore({ score: -1, victory: false, elapsedMs: 20_000 }), 'score');
  assert.equal(rejectScore({ score: 10.5, victory: false, elapsedMs: 20_000 }), 'score');
  assert.equal(rejectScore({ score: 100, victory: false, elapsedMs: 13_999 }), 'elapsed');
  assert.equal(rejectScore({ score: 100, victory: true, elapsedMs: 64_999 }), 'victory');
  assert.equal(rejectScore({ score: 40_001, victory: false, elapsedMs: 20_000 }), 'rate');
  assert.equal(rejectScore({ score: 40_000, victory: false, elapsedMs: 20_000 }), null);
  assert.equal(rejectScore({ score: 70_000, victory: false, elapsedMs: 35_000 }), null);
  assert.equal(rejectScore({ score: 100, victory: true, elapsedMs: 65_000 }), null);
  assert.equal(rejectScore({ score: 100, victory: false, elapsedMs: 14_000 }), null);
});

test('key prefix is prod only in production and keeps preview off that board', async () => {
  assert.equal(keyPrefix('production'), 'prod:');
  assert.equal(keyPrefix('preview'), 'preview:');
  assert.equal(keyPrefix('development'), 'preview:');
  assert.equal(keyPrefix(undefined), 'preview:');
  assert.equal(keyPrefix(''), 'preview:');

  let now = Date.UTC(2026, 0, 1, 12, 0, 0);
  const store = new MemoryStore(() => now);
  const depsFor = (prefix) => ({ store, secret: 'test-secret', now: () => now, prefix });
  const save = async (prefix, ip, score) => {
    const deps = depsFor(prefix);
    const started = await handleStart(new Request('https://game.test/api/run/start', {
      method: 'POST',
      headers: { 'x-real-ip': ip },
    }), deps);
    const { token } = await started.json();
    now += 20_000;
    const saved = await handleSubmit(new Request('https://game.test/api/leaderboard/submit', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-real-ip': ip },
      body: JSON.stringify({ token, nickname: 'Pie', score, victory: false, version: GAME_VERSION }),
    }), deps);
    assert.equal(saved.status, 200);
  };
  await save('preview:', '203.0.113.9', 100);
  await save('prod:', '203.0.113.8', 500);
  const scores = async (prefix) => {
    const res = await handleBoard(new Request('https://game.test/api/leaderboard?range=all'), depsFor(prefix));
    const body = await res.json();
    return body.entries.map((entry) => entry.score);
  };
  assert.deepEqual(await scores('preview:'), [100]);
  assert.deepEqual(await scores('prod:'), [500]);
  assert.equal(await store.pttl('lb:all'), -2);
  assert.equal(await store.pttl('preview:lb:all:best'), -1);
  assert.equal(await store.pttl('prod:lb:all:best'), -1);
});

test('iso week keys use the UTC week-year', () => {
  assert.equal(isoWeekKey(Date.UTC(2026, 0, 1)), '2026-W01');
  assert.equal(isoWeekKey(Date.UTC(2025, 11, 29)), '2026-W01');
  assert.equal(isoWeekKey(Date.UTC(2025, 11, 28)), '2025-W52');
});

test('token sign, verify, tamper and secret derivation', async () => {
  const runId = crypto.randomUUID();
  const token = await signToken('test-secret', runId, 1_700_000_000_000);
  assert.deepEqual(await readToken('test-secret', token), { runId, issuedAt: 1_700_000_000_000 });
  assert.equal(await readToken('test-secret', `${token}aa`), null);
  assert.equal(await readToken('other-secret', token), null);
  assert.equal(await readToken('test-secret', ''), null);
  const again = await deriveSigningSecret('test-kv-token');
  assert.equal(again, await deriveSigningSecret('test-kv-token'));
  assert.notEqual(again, await deriveSigningSecret('other-token'));
  assert.match(again, /^[0-9a-f]{64}$/);
  assert.equal(again.includes('test-kv-token'), false);
});

test('forged, missing and reused tokens are rejected', async () => {
  const game = world();
  const started = await game.start();
  assert.equal(started.status, 200);
  assert.equal(typeof started.token, 'string');
  const missing = await game.submit('');
  assert.equal(missing.status, 401);
  const last = started.token.at(-1) === 'a' ? 'b' : 'a';
  const forged = await game.submit(`${started.token.slice(0, -1)}${last}`);
  assert.equal(forged.status, 401);
  assert.equal(forged.body.error, 'token');
  game.advance(20_000);
  const ok = await game.submit(started.token);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.ok, true);
  assert.deepEqual(ok.body, { ok: true });
  const reuse = await game.submit(started.token);
  assert.equal(reuse.status, 409);
  assert.equal(reuse.body.error, 'used');
  const board = await game.board('all');
  assert.equal(board.body.entries.length, 1);
  assert.equal(board.body.entries[0].nickname, 'Pie');
  assert.equal(board.body.entries[0].score, 100);
  assert.equal(board.body.entries[0].elapsedMs, 20_000);
  assert.equal(board.headers.get('cache-control'), 'public, s-maxage=10, max-age=10');
});

test('server elapsed ignores any client-reported time', async () => {
  const game = world();
  const started = await game.start();
  game.advance(10_000);
  const early = await game.submit(started.token, { elapsed: 999_999, score: 100 });
  assert.equal(early.status, 400);
  assert.equal(early.body.error, 'elapsed');
  const runId = started.token.split('.')[0];
  assert.equal(await game.store.get(`preview:run:${runId}`), `v1:${Date.UTC(2026, 0, 1, 12, 0, 0)}`);
  assert.equal(await game.store.get(`run:${runId}`), null);
  game.advance(10_000);
  const ok = await game.submit(started.token, { score: 40_000, victory: false });
  assert.equal(ok.status, 200);
  assert.equal((await game.board()).body.entries[0].elapsedMs, 20_000);
});

test('victory floor, score cap and points per second', async () => {
  const cap = world('203.0.113.20');
  let started = await cap.start();
  cap.advance(80_000);
  let result = await cap.submit(started.token, { score: 70_001, victory: true });
  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'score');

  const fastWin = world('203.0.113.21');
  started = await fastWin.start();
  fastWin.advance(64_000);
  result = await fastWin.submit(started.token, { score: 100, victory: true });
  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'victory');
  fastWin.advance(1_000);
  result = await fastWin.submit(started.token, { score: 100, victory: true });
  assert.equal(result.status, 200);

  const rate = world('203.0.113.22');
  started = await rate.start();
  rate.advance(20_000);
  result = await rate.submit(started.token, { score: 40_001, victory: false });
  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'rate');
  result = await rate.submit(started.token, { score: 40_000, victory: false });
  assert.equal(result.status, 200);
});

test('bad nicknames do not burn the run token', async () => {
  const game = world('203.0.113.30');
  const started = await game.start();
  game.advance(20_000);
  const blocked = await game.submit(started.token, { nickname: 'xxfuck' });
  assert.equal(blocked.status, 400);
  assert.equal(blocked.body.error, 'nickname');
  const saved = await game.submit(started.token, { nickname: '  Noam  ' });
  assert.equal(saved.status, 200);
  assert.equal((await game.board()).body.entries[0].nickname, 'Noam');
});

test('rate limits are per IP hash and per token', async () => {
  const game = world('203.0.113.40');
  for (let i = 0; i < LIMITS.startsPerMinute; i++) {
    const started = await game.start();
    assert.equal(started.status, 200, `start ${i}`);
  }
  const blocked = await game.start();
  assert.equal(blocked.status, 429);
  assert.equal(blocked.headers.get('retry-after'), '60');
  const other = await game.start({ ip: '203.0.113.41' });
  assert.equal(other.status, 200);

  const submitter = world('203.0.113.50');
  const started = await submitter.start();
  for (let i = 0; i < LIMITS.submitsPerMinute; i++) {
    const res = await handleSubmit(new Request('https://game.test/api/leaderboard/submit', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-real-ip': `198.51.100.${i}` },
      body: JSON.stringify({ token: started.token, nickname: 'no', score: 1, victory: false, version: GAME_VERSION }),
    }), submitter.deps);
    assert.equal(res.status, 400);
  }
  const limited = await handleSubmit(new Request('https://game.test/api/leaderboard/submit', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-real-ip': '198.51.100.40' },
    body: JSON.stringify({
      token: started.token, nickname: 'Pie', score: 1, victory: false, version: GAME_VERSION,
    }),
  }), submitter.deps);
  assert.equal(limited.status, 429);
  const runId = started.token.split('.')[0];
  assert.match(await submitter.store.get(`preview:run:${runId}`), /^v1:/);
  assert.equal(await submitter.store.get(`run:${runId}`), null);
});

test('rate limit window starts on the first hit and is not extended by later hits', async () => {
  const game = world('203.0.113.60');
  for (let i = 0; i < LIMITS.startsPerMinute; i++) {
    assert.equal((await game.start()).status, 200);
    game.advance(5_000);
  }
  assert.equal((await game.start()).status, 429);
  // Hits ran from 0s to 50s. The window opened at 0s, so it is still closed at 59s
  // and open again at 61s, even though the latest hit was only 11s earlier.
  game.advance(9_000);
  assert.equal((await game.start()).status, 429);
  game.advance(2_000);
  assert.equal((await game.start()).status, 200);
});

test('start costs two storage round trips and a save costs three', async () => {
  const game = world('203.0.113.70');
  const trips = () => game.store.batches;
  let getdels = 0;
  const getdel = game.store.getdel.bind(game.store);
  game.store.getdel = (k) => { getdels++; return getdel(k); };
  let sets = 0;
  const set = game.store.set.bind(game.store);
  game.store.set = (...args) => { sets++; return set(...args); };
  const before = trips();
  const { token } = await game.start();
  assert.equal(trips() - before + sets, 2);
  game.advance(80_000);
  const mid = trips();
  const res = await game.submit(token, { score: 100 });
  assert.equal(res.status, 200);
  assert.equal(trips() - mid + getdels, 3);
});

test('boards keep the top 50 for the ISO week and all-time', async () => {
  const game = world('203.0.113.60');
  for (let score = 1; score <= 51; score++) {
    const started = await game.start({ ip: `203.0.113.${60 + score}` });
    assert.equal(started.status, 200);
    game.advance(20_000);
    const saved = await game.submit(started.token, { score, nickname: `Pie${score}` }, { ip: `198.51.100.${score}` });
    assert.equal(saved.status, 200, `score ${score}`);
  }
  const all = await game.board('all');
  assert.equal(all.body.entries.length, 50);
  assert.equal(all.body.entries[0].score, 51);
  assert.equal(all.body.entries.at(-1).score, 2);
  assert.equal(all.body.entries.some((entry) => entry.score === 1), false);
  const week = await game.board('week');
  assert.equal(week.body.range, 'week');
  assert.equal(week.body.week, '2026-W01');
  assert.equal(week.body.entries.length, 50);
  const weekTtl = await game.store.pttl('preview:lb:week:2026-W01:best');
  assert.ok(weekTtl > 14 * 86_400_000 && weekTtl <= 15 * 86_400_000);
  assert.equal(await game.store.pttl('lb:week:2026-W01'), -2);
  assert.equal(await game.store.pttl('preview:lb:all:best'), -1);
  assert.equal(await game.store.pttl('lb:all'), -2);
  const bad = await game.board('nope');
  assert.equal(bad.status, 400);
});

test('client stays quiet when the API is down or the nickname is rejected', async () => {
  let called = false;
  const blocked = await submitWith({
    nickname: 'fuck',
    score: 10,
    victory: false,
    token: 'token',
    fetchImpl: async () => {
      called = true;
      return new Response('{}');
    },
  });
  assert.equal(called, false);
  assert.equal(blocked.message, COPY.nickBlocked);
  const offline = await submitWith({
    nickname: 'Pie',
    score: 10,
    victory: false,
    token: null,
    fetchImpl: async () => {
      throw new Error('should not be called');
    },
  });
  assert.equal(offline.message, COPY.offline);
  const down = await submitWith({
    nickname: 'Pie',
    score: 10,
    victory: false,
    token: 'token',
    fetchImpl: async () => {
      throw new Error('down');
    },
  });
  assert.equal(down.ok, false);
  assert.equal(down.message, COPY.offline);
  assert.equal(messageForSubmit(429, 'rate').message, COPY.rate);
  assert.equal(messageForSubmit(200).message, COPY.saved);
  assert.equal(messageForSubmit(401, 'token').burnToken, true);
  for (const [status, error] of [[401, 'token'], [409, 'token'], [400, 'nickname'], [400, 'blocked']]) {
    assert.equal(messageForSubmit(status, error).retryable, false);
  }
  assert.equal(messageForSubmit(400, 'elapsed').burnToken, false);

  const original = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error('offline');
  };
  try {
    assert.doesNotThrow(() => beginRun());
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(currentRunToken(), null);
  } finally {
    globalThis.fetch = original;
  }

  let submits = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes('/api/run/start')) {
      return new Response(JSON.stringify({ token: 'run-token' }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    submits += 1;
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    beginRun();
    rememberFinishedRun(20, false);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const first = await submitNickname('Pie');
    const second = await submitNickname('Pie');
    assert.equal(first.ok, true);
    assert.equal(second.message, first.message);
    assert.equal(submits, 1);
  } finally {
    globalThis.fetch = original;
  }
});

test('a tied personal best highlights one row', () => {
  const entries = [
    { nickname: 'Pie', score: 10 },
    { nickname: 'pie', score: 10 },
    { nickname: 'Other', score: 9 },
  ];
  assert.equal(ownBestIndex(entries, 'Pie'), 0);
  assert.equal(ownBestIndex(entries, '  '), -1);
  assert.equal(ownBestIndex([{ nickname: 'Noam', score: 4 }, { nickname: 'Noam', score: 9 }], 'noam'), 1);
});

test('hook, storage names and version stay wired without a new env var', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(GAME_VERSION, pkg.version);
  assert.equal(pkg.dependencies['@upstash/redis'] != null, true);
  const scene = read('src/scenes/GameScene.ts');
  const end = scene.slice(scene.indexOf('private endGame'));
  const finalizeAt = end.indexOf('this.combat.finalize()');
  const rememberAt = end.indexOf('rememberFinishedRun(');
  assert.ok(finalizeAt >= 0 && rememberAt > finalizeAt);
  assert.match(scene, /beginRun\(\)/);
  assert.match(read('src/leaderboard/client.ts'), /beatempie\.nickname\.v1/);
  assert.doesNotMatch(read('src/systems/SaveSystem.ts'), /nickname/);
  const config = JSON.parse(read('vercel.json'));
  assert.deepEqual(config.regions, ['fra1']);
  assert.match(config.headers[1].headers[0].value, /frame-ancestors/);
  const upstash = read('api/_lib/upstash.ts');
  assert.match(upstash, /Redis\.fromEnv/);
  assert.match(upstash, /KV_REST_API_URL/);
  assert.match(upstash, /KV_REST_API_TOKEN/);
  assert.doesNotMatch(upstash, /eyJ[A-Za-z0-9_-]{20,}/);
});

test('submit accepts 2048 UTF-8 bytes and rejects a stream beyond the fixed bound', async () => {
  const encoder = new TextEncoder();
  for (const expected of [2047, 2048, 2049]) {
    const { deps } = world();
    const prefix = '{"label":"\u00e9';
    const suffix = '"}';
    const payload = encoder.encode(prefix + ' '.repeat(expected - encoder.encode(prefix + suffix).length) + suffix);
    assert.equal(payload.length, expected);
    let part = 0;
    let canceled = false;
    const stream = new ReadableStream({
      pull(controller) {
        if (part === 0) controller.enqueue(payload.subarray(0, 11));
        else if (part === 1) controller.enqueue(payload.subarray(11));
        else if (expected <= 2048) controller.close();
        part++;
      },
      cancel() { canceled = true; },
    }, { highWaterMark: 0 });
    const response = await handleSubmit(new Request('https://game.test/api/leaderboard/submit', {
      method: 'POST', body: stream, duplex: 'half',
      headers: { 'x-real-ip': '203.0.113.10' },
    }), deps);
    const accepted = expected <= 2048;
    assert.equal(response.status, accepted ? 401 : 400);
    assert.deepEqual(await response.json(), { error: accepted ? 'token' : 'body' });
    assert.equal(canceled, !accepted);
  }
});

test('valid small submission remains retryable after size rejection or transient store write failure', async () => {
  const w = world();
  const { token } = await w.start();
  w.advance(20_000);
  const tooLarge = await w.submit(token, { filler: ' '.repeat(2049) });
  assert.equal(tooLarge.status, 400);
  assert.deepEqual(tooLarge.body, { error: 'body' });
  const realBatch = w.store.batch.bind(w.store);
  let failed = false;
  w.store.batch = (ops) => {
    if (!failed && ops.some((op) => op.op === 'zadd')) {
      failed = true;
      throw new Error('synthetic storage write failure');
    }
    return realBatch(ops);
  };
  await assert.rejects(w.submit(token), /synthetic storage write failure/);
  assert.ok(failed);
  assert.equal((await w.submit(token)).status, 200);
  assert.equal((await w.submit(token)).status, 409);
});
