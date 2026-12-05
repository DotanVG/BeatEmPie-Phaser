import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Buffer } from 'node:buffer';
import ts from 'typescript';
import { EnemyAttackCycle, NEW_ENEMY_ATTACKS } from '../src/entities/EnemyAttackCycle.ts';
import { ENEMY_TYPES } from '../src/data/enemyTypes.ts';

const enemyDouble = `export class Enemy {
  status = { speedMultiplier: 1 }; pose = ''; isAlive = true;
  constructor(scene,x,y,def) { Object.assign(this,{gscene:scene,x,y,def}); }
  setVelocity(vx,vy) { Object.assign(this,{vx,vy}); }
}`;
const stubUrl = `data:text/javascript;base64,${Buffer.from(enemyDouble).toString('base64')}`;
async function loadSource(path) {
  const url = new URL(path, import.meta.url);
  const compiled = ts.transpileModule(readFileSync(url, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText.replace(/from '(\.\.?\/[^']+)'/g, (_, path) =>
    `from '${path === './Enemy' ? stubUrl : new URL(`${path}.ts`, url).href}'`);
  return import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);
}
const { RomiEnemy } = await loadSource('../src/entities/RomiEnemy.ts');
const { EnemyHazards } = await loadSource('../src/systems/EnemyHazards.ts');

for (const [kind, timing] of Object.entries(NEW_ENEMY_ATTACKS)) {
  test(`${kind}: full telegraph -> attack -> recover, range guard and pause`, () => {
    const cycle = new EnemyAttackCycle(timing);
    cycle.tick(10000, false);
    assert.equal(cycle.phase, 'approach');
    cycle.tick(1, true);
    assert.equal(cycle.phase, 'telegraph');
    cycle.tick(0);
    assert.equal(cycle.remaining, timing.telegraph);
    cycle.tick(timing.telegraph - 1);
    assert.equal(cycle.phase, 'telegraph');
    cycle.tick(1);
    assert.equal(cycle.phase, 'attack');
    cycle.tick(timing.attack);
    assert.equal(cycle.phase, 'recover');
    cycle.tick(timing.recover);
    assert.equal(cycle.phase, 'approach');
    assert.equal(cycle.remaining, timing.cooldown);
  });

  test(`${kind}: actual AI poses, movement, safe windows and attack dispatch`, () => {
    const attacks = [];
    const scene = {
      player: { x: 700, y: 930 }, effects: { ring() {} },
      enemyHazards: { burstSpines: () => attacks.push('spines'), shockZone: () => attacks.push('zone') },
    };
    const enemy = new RomiEnemy(scene, 600, 900, kind);
    enemy.updateAI(1);
    assert.ok(Math.abs(enemy.vx) > 0, 'moves before attacking');
    if (kind === 'seaUrchin') assert.equal(enemy.vy, 0);
    enemy.updateAI(timing.cooldown);
    assert.equal(enemy.attackCycle.phase, 'telegraph');
    assert.equal(enemy.pose, kind === 'seaUrchin' ? 'puff-telegraph' : kind === 'seaSnake' ? 'coil' : 'charge-glow');
    assert.equal(attacks.length, 0);
    assert.equal(enemy.canContactDamage, kind === 'seaUrchin');
    enemy.updateAI(timing.telegraph - 1);
    assert.equal(attacks.length, 0);
    enemy.updateAI(1);
    assert.equal(enemy.attackCycle.phase, 'attack');
    assert.equal(enemy.pose, kind === 'seaUrchin' ? 'burst' : kind === 'seaSnake' ? 'lunge' : 'shock');
    assert.equal(enemy.canContactDamage, true);
    if (kind === 'seaSnake') assert.ok(Math.hypot(enemy.vx, enemy.vy) > ENEMY_TYPES.seaSnake.speed * 3);
    else assert.equal(attacks.length, 1);
    enemy.updateAI(timing.attack);
    assert.equal(enemy.attackCycle.phase, 'recover');
    assert.equal(enemy.canContactDamage, kind === 'seaUrchin');
    if (kind === 'seaSnake') { assert.equal(enemy.pose, 'recover'); assert.equal(enemy.vx, 0); }
  });
}

test('large frame cannot skip the readable telegraph', () => {
  const cycle = new EnemyAttackCycle(NEW_ENEMY_ATTACKS.seaSnake);
  cycle.tick(30000);
  assert.equal(cycle.phase, 'telegraph');
  assert.equal(cycle.remaining, 500);
});

test('seven radial spines have short range; zones slow only on overlap and expire/clean up', () => {
  const nodes = [];
  let damage = 0, slows = 0;
  const scene = {
    textures: { exists: () => true }, anims: { exists: () => true },
    add: { sprite(x, y) {
      const node = { x, y, active: true, play() {},
        setDepth() { return this; }, setRotation() { return this; }, setScale() { return this; },
        setDisplaySize() { return this; }, setAlpha() { return this; }, destroy() { this.active = false; },
      }; nodes.push(node); return node;
    } },
    player: { x: 800, y: 900, takeDamage: n => { damage += n; }, applyShockSlow: () => { slows++; } },
  };
  const owner = { x: 600, y: 900, def: ENEMY_TYPES.seaUrchin, status: { isConfused: false }, isAlive: true };
  const fx = new EnemyHazards(scene);
  fx.burstSpines(owner);
  assert.equal(nodes.length, 7);
  fx.tick(0);
  assert.ok(nodes.every(n => n.x === 600 && n.y === 900));
  fx.tick(500);
  assert.ok(nodes.every(n => Math.hypot(n.x - 600, n.y - 900) <= 176));
  assert.equal(damage, 0);
  fx.tick(151);
  assert.ok(nodes.every(n => !n.active));
  owner.def = ENEMY_TYPES.jellyfish;
  fx.shockZone(owner);
  fx.tick(16);
  assert.equal(slows, 0);
  scene.player.x = 620;
  fx.tick(16);
  assert.equal(slows, 1);
  assert.equal(damage, 3);
  fx.tick(16);
  assert.equal(damage, 3, 'tick throttled');
  scene.player.x = 800;
  fx.tick(16);
  assert.equal(slows, 2, 'no slow refresh outside');
  owner.isAlive = false;
  fx.tick(16);
  assert.ok(nodes.every(n => !n.active));
  fx.destroy();
});
