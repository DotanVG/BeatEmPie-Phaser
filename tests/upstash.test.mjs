import test from 'node:test';
import assert from 'node:assert/strict';
import { readHashFields } from '../api/_lib/upstash.ts';

test('Upstash raw HMGET preserves field order and normalizes mixed/null values', async () => {
  const fields = ['z', 'missing', 'a', 'boolean', 'object', 'infinite', 'undefined'];
  const calls = [];
  const raw = { async hmget(key, ...requested) {
    calls.push([key, ...requested]);
    return ['{"score":500}', null, 42, false, {}, Infinity, undefined];
  } };
  assert.deepEqual(await readHashFields(raw, 'entries', fields),
    ['{"score":500}', null, '42', null, null, null, null]);
  assert.deepEqual(calls, [['entries', ...fields]]);
  assert.deepEqual(await readHashFields(raw, 'entries', []), []);
  assert.equal(calls.length, 1);
});

test('Upstash deserialized HMGET field maps use requested order, including absent fields', async () => {
  const db = { async hmget() { return { a: 42, z: 'row', missing: null }; } };
  assert.deepEqual(await readHashFields(db, 'entries', ['z', 'missing', 'a', 'absent']),
    ['row', null, '42', null]);
  assert.deepEqual(await readHashFields({ async hmget() { return null; } }, 'entries', ['z']), [null]);
});

test('Upstash batch sends every op in one pipeline request, in order', async () => {
  const { createServer } = await import('node:http');
  const seen = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      seen.push({ url: req.url, body: JSON.parse(body) });
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(JSON.parse(body).map((_, i) => ({ result: i === 0 ? 3 : 1 }))));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const env = globalThis.process.env;
  const saved = { url: env.KV_REST_API_URL, token: env.KV_REST_API_TOKEN };
  env.KV_REST_API_URL = `http://127.0.0.1:${server.address().port}`;
  env.KV_REST_API_TOKEN = 'test-only';
  try {
    const { upstashStore } = await import('../api/_lib/upstash.ts');
    const results = await upstashStore().batch([
      { op: 'incr', key: 'rl' },
      { op: 'expire', key: 'rl', seconds: 60, nx: true },
      { op: 'hset', key: 'b:entries', field: 'n:pie:5', value: '{}' },
      { op: 'zadd', key: 'b:best', score: 5, member: 'n:pie', gt: true },
      { op: 'expire', key: 'w', seconds: 9 },
    ]);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].url, '/pipeline');
    assert.deepEqual(seen[0].body, [
      ['incr', 'rl'],
      ['expire', 'rl', 60, 'NX'],
      ['hset', 'b:entries', 'n:pie:5', '{}'],
      ['zadd', 'b:best', 'ch', 'gt', 5, 'n:pie'],
      ['expire', 'w', 9],
    ]);
    assert.equal(Number(results[0]), 3);
  } finally {
    server.close();
    env.KV_REST_API_URL = saved.url;
    env.KV_REST_API_TOKEN = saved.token;
    if (saved.url === undefined) delete env.KV_REST_API_URL;
    if (saved.token === undefined) delete env.KV_REST_API_TOKEN;
  }
});
