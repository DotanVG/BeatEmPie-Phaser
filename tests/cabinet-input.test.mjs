import assert from 'node:assert/strict';
import test from 'node:test';
import { cabinetParent, createCabinetReceiver, fitCabinetViewport } from '../src/game/cabinetInput.ts';

const nonce = '66533f3d-edd1-48a0-8bb7-2197f2454291';
const other = '66533f3d-edd1-48a0-8bb7-2197f2454292';
const base = { type: 'dv-arcade', v: 1, nonce };
const probe = { ...base, kind: 'input-probe' };
const state = (sequence, buttons, x = 0, y = 0) => ({ ...base, kind: 'input-state', sequence, x, y, buttons });
const neutral = { x: 0, y: 0, pressed: 0 };
test('cabinet layout is opt-in, framed and restricted to exact Man Cave origins', () => {
  assert.equal(cabinetParent('?cabinet=1', 'https://dotanv.vercel.app/path', true), 'https://dotanv.vercel.app');
  assert.equal(cabinetParent('?cabinet=1', 'https://dotanv-git-staging-dotanvgs-projects.vercel.app/', true), 'https://dotanv-git-staging-dotanvgs-projects.vercel.app');
  assert.equal(cabinetParent('?cabinet=1', 'https://dotanv.vercel.app.attacker.example/', true), null);
  assert.equal(cabinetParent('?cabinet=1', '', true), null);
  assert.equal(cabinetParent('?cabinet=1', 'https://dotanv.vercel.app/', false), null);
  assert.equal(cabinetParent('?embed=1', 'https://dotanv.vercel.app/', true), null);
  assert.deepEqual(fitCabinetViewport(390, 844), { width: 390, height: 219, left: 0, top: 312 });
  assert.deepEqual(fitCabinetViewport(844, 390), { width: 693, height: 390, left: 75, top: 0 });
});

test('receiver rejects replay/malformed state, edges actions and flips Y', () => {
  const bridge = createCabinetReceiver();
  bridge.receive(state(1, 1, 1), 0);
  assert.deepEqual(bridge.consume(0), neutral);
  assert.deepEqual(bridge.receive(probe, 20), { ...base, kind: 'input-ready' });
  bridge.receive(state(2, 5, 1, 0.5), 21);
  bridge.receive(state(1, 2, -1, -1), 22);
  bridge.receive(state(4, 9, -1, 1), 23);
  bridge.receive({ ...state(4, 0), nonce: other }, 24);
  bridge.receive(state(4, 0, Number.NaN), 25);
  assert.deepEqual(bridge.consume(25), { x: 1, y: -0.5, pressed: 5 });
  bridge.receive(probe, 26); // Retries do not create a replay window.
  bridge.receive(state(3, 5, 0.05), 30);
  assert.deepEqual(bridge.consume(30), neutral);
  bridge.receive(state(4, 0), 40);
  bridge.receive(state(5, 2), 45);
  bridge.receive(state(6, 0), 46); // Quick tap survives two packets in one game frame.
  assert.deepEqual(bridge.consume(50), { x: 0, y: 0, pressed: 2 });
});

test('disconnect clears movement and prevents re-triggering a held button', () => {
  const bridge = createCabinetReceiver();
  bridge.receive(probe, 0);
  bridge.receive(state(1, 1, 1), 10);
  assert.deepEqual(bridge.consume(411), neutral);
  bridge.receive(state(2, 1, 1), 420);
  assert.deepEqual(bridge.consume(421), { x: 1, y: 0, pressed: 0 });
  bridge.neutralize();
  assert.deepEqual(bridge.consume(422), neutral);
  assert.deepEqual(bridge.receive({ ...probe, nonce: other }, 430), { ...base, nonce: other, kind: 'input-ready' });
  bridge.receive(state(3, 1, 1), 431);
  assert.deepEqual(bridge.consume(431), neutral);
});

