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
