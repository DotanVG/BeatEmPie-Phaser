import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers';
import { MemoryStore } from '../api/_lib/memory.ts';
import { handleStart, handleSubmit, handleBoard } from '../api/_lib/handlers.ts';
import { ScoreSave } from '../src/leaderboard/saveState.ts';
import { beginRun, rememberFinishedRun, currentScoreSave, submitNickname, retryOfflineScore, savedMessage } from '../src/leaderboard/client.ts';
import { SAVE_COPY } from '../src/leaderboard/copy.ts';

const flush = () => new Promise((resolve) => setImmediate(resolve));
const response = (body, status = 200) => new Response(JSON.stringify(body), { status });

test('ZADD GT matches Redis: insert, reject lower/tie, accept higher', async () => {
  const store = new MemoryStore(() => 0);
  assert.equal(await store.zadd('board', 100, 'pie', { gt: true }), 1);
  assert.equal(await store.zadd('board', 50, 'pie', { gt: true }), 0);
  assert.equal(await store.zadd('board', 100, 'pie', { gt: true }), 0);
  assert.deepEqual(await store.zrangeWithScores('board', 0, -1), [{ member: 'pie', score: 100 }]);
  assert.equal(await store.zadd('board', 200, 'pie', { gt: true }), 1);
  assert.equal((await store.zrangeWithScores('board', 0, -1)).length, 1);
  assert.deepEqual(await store.zrangeWithScores('board', 0, -1), [{ member: 'pie', score: 200 }]);
});

test('submit uses two GT updates in 3 round trips, no board/cardinality reads; preserves legacy best and one row per name', async () => {
  let now = Date.UTC(2026, 11, 5);
  const store = new MemoryStore(() => now);
  const calls = [];
  const traced = new Proxy(store, { get(target, name) {
    const value = target[name];
    return typeof value === 'function' ? (...args) => { calls.push([name, ...args]); return value.apply(target, args); } : value;
  } });
  const deps = { store: traced, secret: 'test-only', now: () => now, prefix: 'preview:' };
  const post = (body) => new Request('http://localhost/api', { method: 'POST', body: JSON.stringify(body) });
  const legacy = { id: 'legacy', nickname: 'PIE', score: 300, victory: true, elapsedMs: 80_000, version: '1.0.0', at: now };
  await store.zadd('preview:lb:all', 300, JSON.stringify(legacy));
  for (const [nickname, score] of [['Pie', 200], [' pie ', 100], ['pIe', 400]]) {
    const { token } = await (await handleStart(post({}), deps)).json();
    now += 80_000;
    calls.length = 0;
    const res = await handleSubmit(post({ token, nickname, score, victory: false, version: '1.0.0' }), deps);
    assert.deepEqual(await res.json(), { ok: true });
    // Fast path: rate limits, claim the run, write both boards. One request each.
    assert.deepEqual(calls.map(([name]) => name), ['batch', 'getdel', 'batch']);
    const zadds = calls.filter(([name]) => name === 'batch').flatMap(([, ops]) => ops).filter((op) => op.op === 'zadd');
    assert.equal(zadds.length, 2);
    assert.ok(zadds.every((op) => op.gt));
    assert.ok(!calls.some(([name]) => ['get', 'zcard', 'zrange', 'zrangeWithScores', 'hmget'].includes(name)));
    const board = await (await handleBoard(new Request('http://localhost/api?range=all'), deps)).json();
    assert.equal(board.entries.length, 1);
    assert.equal(board.entries[0].score, Math.max(300, score));
  }
  const { token } = await (await handleStart(post({}), deps)).json();
  now += 80_000;
  const rejected = await handleSubmit(post({ token, nickname: 'Pie', score: 70_001, victory: false, version: '1.0.0' }), deps);
  assert.equal(rejected.status, 400);
  assert.deepEqual(await rejected.json(), { error: 'score' });
});

test('invalid nickname keeps the card ready and never starts networking; positive scores only', async () => {
  let sends = 0;
  const save = new ScoreSave(123, async () => { sends++; return { ok: true, message: 'ok' }; });
  const phases = [];
  save.subscribe(() => phases.push(save.phase));
  for (const name of ['ab', 'hi!', 'xxfuck']) {
    assert.equal(save.start(name), false);
    assert.equal(save.phase, 'ready');
    assert.ok(save.error);
  }
  assert.equal(sends, 0);
  assert.ok(!phases.includes('saving'));
  assert.equal(new ScoreSave(0, async () => { throw Error('zero'); }).start('Pie'), false);
});

test('legacy personal best remains discoverable outside the new top 50', async () => {
  let now = Date.UTC(2026, 11, 5);
  const store = new MemoryStore(() => now);
  const deps = { store, secret: 'local-test', now: () => now, prefix: 'preview:' };
  const post = (body) => new Request('http://localhost/api', { method: 'POST', body: JSON.stringify(body) });
  await store.zadd('preview:lb:all', 300, JSON.stringify({ id: 'legacy', nickname: 'OldPie', score: 300,
    victory: false, elapsedMs: 80_000, version: '1.0.0', at: now }));
  for (let i = 0; i < 52; i++) {
    const { token } = await (await handleStart(post({}), deps)).json();
    now += 80_000;
    assert.equal((await handleSubmit(post({ token, nickname: i === 51 ? 'oldpie' : `NewPie${i}`,
      score: i === 51 ? 200 : 400 + i, victory: false, version: '1.0.0' }), deps)).status, 200);
  }
  const board = await (await handleBoard(new Request('http://localhost/api?range=all&nickname=OLDPIE'), deps)).json();
  assert.equal(board.entries.length, 50);
  assert.equal(board.entries.some((row) => row.nickname.toLowerCase() === 'oldpie'), false);
  assert.equal(board.best, 300);
});

test('partial storage failure restores the same token and a retry repairs metadata', async () => {
  let now = Date.UTC(2026, 11, 5);
  const store = new MemoryStore(() => now);
  const deps = { store, secret: 'local-test', now: () => now, prefix: 'preview:' };
  const post = (body) => new Request('http://localhost/api', { method: 'POST', body: JSON.stringify(body) });
  const { token } = await (await handleStart(post({}), deps)).json();
  now += 80_000;
  const body = { token, nickname: 'RetryPie', score: 12345, victory: true, version: '1.0.0' };
  const hset = store.hset.bind(store);
  let once = true;
  store.hset = async (...args) => {
    if (once && args[0].includes(':week:')) { once = false; throw Error('local storage fault'); }
    return hset(...args);
  };
  await assert.rejects(handleSubmit(post(body), deps), /local storage fault/);
  assert.match(await store.get(`preview:run:${token.split('.')[0]}`), /^v1:/);
  assert.equal((await handleSubmit(post(body), deps)).status, 200);
  for (const range of ['all', 'week']) {
    const board = await (await handleBoard(new Request(`http://localhost/api?range=${range}&nickname=RetryPie`), deps)).json();
    assert.equal(board.entries[0].score, 12345);
    assert.equal(board.best, 12345);
  }
});

test('optimistic state closes synchronously, rolls back on rejection and retries once to success', async () => {
  let settle;
  let calls = 0;
  const save = new ScoreSave(123, () => { calls++; return new Promise((resolve) => { settle = resolve; }); });
  assert.equal(save.start('Pie'), true);
  assert.equal(save.phase, 'saving');
  assert.equal(save.start('Pie'), false);
  settle({ ok: false, message: 'That run could not be saved.' });
  await flush();
  assert.equal(save.phase, 'ready');
  assert.match(save.error, /could not/);
  assert.equal(save.start('ab'), false);
  assert.equal(save.result, null);
  assert.equal(save.phase, 'ready');
  assert.equal(save.start('Pie'), true);
  settle({ ok: true, message: 'Saved.' });
  await flush();
  assert.equal(save.phase, 'saved');
  assert.equal(save.start('Pie'), false);
  assert.equal(calls, 2);
});

test('offline score persists, auto-retries only once, and success disables this run', async () => {
  const originalFetch = globalThis.fetch;
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const values = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  } });
  let online = false;
  let submits = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes('/run/start')) return response({ token: 'offline-test-token' });
    submits++;
    if (!online) throw Error('offline');
    return response({ ok: true });
  };
  try {
    beginRun();
    rememberFinishedRun(321, false);
    const save = currentScoreSave();
    assert.equal((await submitNickname('Shushki')).offline, true);
    const retained = JSON.parse(values.get('beatempie.pending-scores.v1'));
    assert.equal(retained[0].score, 321);
    assert.equal(retained[0].nickname, 'Shushki');
    const auto = await retryOfflineScore();
    assert.equal(auto.ok, false);
    assert.equal(typeof auto.retry, 'function');
    assert.equal(await retryOfflineScore(), null);
    assert.equal(submits, 2);
    online = true;
    save.start('Shushki');
    await flush();
    assert.equal(save.phase, 'saved');
    assert.deepEqual(JSON.parse(values.get('beatempie.pending-scores.v1')), []);
    assert.equal((await submitNickname('Shushki')).ok, true);
    assert.equal(submits, 3);
    beginRun(); rememberFinishedRun(654, true);
    online = false;
    await submitNickname('SecondPie');
    online = true;
    assert.equal((await retryOfflineScore()).ok, true);
    assert.equal(currentScoreSave().phase, 'saved');
    assert.equal(currentScoreSave().start('SecondPie'), false);
    assert.equal(await retryOfflineScore(), null);
    beginRun(); rememberFinishedRun(987, false);
    online = false;
    await submitNickname('ThirdPie');
    beginRun(); // The failed run is no longer the active run.
    const oldRunAuto = await retryOfflineScore();
    assert.equal(oldRunAuto.ok, false);
    online = true;
    assert.equal((await oldRunAuto.retry()).ok, true);
    assert.deepEqual(JSON.parse(values.get('beatempie.pending-scores.v1')), []);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
    else delete globalThis.localStorage;
  }
});

test('in-flight old run cannot consume a new run; duplicate submits share one request', async () => {
  const originalFetch = globalThis.fetch;
  let starts = 0;
  const requests = [];
  let settle;
  globalThis.fetch = async (url, opts) => {
    if (String(url).includes('/run/start')) return response({ token: `token-${++starts}` });
    requests.push(JSON.parse(opts.body));
    return new Promise((resolve) => { settle = resolve; });
  };
  try {
    beginRun(); rememberFinishedRun(111, false);
    const first = submitNickname('OldPie');
    const duplicate = submitNickname('OldPie');
    await flush();
    beginRun(); rememberFinishedRun(222, true);
    settle(response({ ok: true }));
    await Promise.all([first, duplicate]);
    assert.equal(requests.length, 1);
    const second = submitNickname('NewPie');
    await flush();
    assert.equal(requests[1].score, 222);
    assert.equal(requests[1].victory, true);
    assert.equal(requests[1].token, 'token-2');
    settle(response({ ok: true }));
    await second;
  } finally { globalThis.fetch = originalFetch; }
});

test('post-ack toasts choose rank, personal best and outside top 50', async () => {
  const original = globalThis.fetch;
  try {
    let entries = [{ nickname: 'Pie', score: 500, rank: 2, victory: false }];
    globalThis.fetch = async () => response({ entries });
    assert.equal(await savedMessage('Pie', 400), 'Saved. Your best is still 500.');
    assert.equal(await savedMessage('Pie', 500), "You're #2!");
    entries = [];
    assert.equal(await savedMessage('Pie', 400), 'Saved. Not in the top 50 yet.');
    globalThis.fetch = async () => response({ entries: [], best: 1000 });
    assert.equal(await savedMessage('Pie', 400), 'Saved. Your best is still 1000.');
  } finally { globalThis.fetch = original; }
  assert.equal(SAVE_COPY.he['card.title'], 'שיא חדש!');
  assert.equal(SAVE_COPY.he['toast.saving'], 'שומר ניקוד');
});
