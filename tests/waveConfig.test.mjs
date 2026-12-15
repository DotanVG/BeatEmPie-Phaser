import test from 'node:test';
import assert from 'node:assert/strict';
import { WAVES } from '../src/data/waveConfig.ts';
import { ENEMY_TYPES } from '../src/data/enemyTypes.ts';
import { LIMITS } from '../src/leaderboard/rules.ts';

const expectedWaves = [
  {
    id: 4, name: 'Here Be Whales', total: 11, score: 2280,
    spawns: [
      { kind: 'fish', count: 4 },
      { kind: 'seaUrchin', count: 2 },
      { kind: 'angryFish', count: 4 },
      { kind: 'whale', count: 1 },
    ],
  },
  {
    id: 5, name: 'Swarm Special', total: 18, score: 3420,
    spawns: [
      { kind: 'fish', count: 6 },
      { kind: 'seaUrchin', count: 2 },
      { kind: 'seaSnake', count: 2 },
      { kind: 'angryFish', count: 5 },
      { kind: 'pufferFish', count: 3 },
    ],
  },
  {
    id: 6, name: 'Heavy Seas', total: 20, score: 5060,
    spawns: [
      { kind: 'fish', count: 3 },
      { kind: 'seaUrchin', count: 1 },
      { kind: 'seaSnake', count: 2 },
      { kind: 'jellyfish', count: 2 },
      { kind: 'angryFish', count: 6 },
      { kind: 'pufferFish', count: 4 },
      { kind: 'whale', count: 2 },
    ],
  },
];

const waveScore = wave => wave.spawns.reduce(
  (score, { kind, count }) => score + count * ENEMY_TYPES[kind].scoreValue, 0,
);

for (const expected of expectedWaves) {
  test(`W${expected.id} ${expected.name} preserves composition, count and all enemy scores`, () => {
    const wave = WAVES.find(({ id }) => id === expected.id);
    assert.ok(wave);
    assert.equal(wave.name, expected.name);
    assert.deepEqual(wave.spawns, expected.spawns);
    assert.equal(wave.spawns.reduce((total, { count }) => total + count, 0), expected.total);
    assert.equal(waveScore(wave), expected.score);
  });
}

test('W7 remains the final bossWhale-only boss wave', () => {
  assert.equal(WAVES.length, 7);
  assert.deepEqual(WAVES.at(-1), {
    id: 7,
    name: 'Captain Leviathan',
    spawns: [{ kind: 'bossWhale', count: 1 }],
    spawnDelayMs: 0,
    isBoss: true,
  });
});

test('all scheduled wave enemy scores stay below the unchanged 70,000 score cap', () => {
  const score = WAVES.reduce((total, wave) => total + waveScore(wave), 0);
  assert.equal(score, 19_020);
  assert.equal(LIMITS.maxScore, 70_000);
  assert.ok(score < LIMITS.maxScore, `${score} must stay below ${LIMITS.maxScore}`);
});
