import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ENEMY_SHEETS, loadEnemySheets, registerEnemyAnims } from '../src/utils/enemyAnims.ts';

test('all 43 manifest sheets exist, have exact PNG dimensions and distinct keys/paths', () => {
  assert.equal(ENEMY_SHEETS.length, 43);
  assert.equal(new Set(ENEMY_SHEETS.map(s => s.key)).size, 43);
  assert.equal(new Set(ENEMY_SHEETS.map(s => s.kind)).size, 8);
  for (const sheet of ENEMY_SHEETS) {
    const png = readFileSync(new URL(`../public/${sheet.path}`, import.meta.url));
    assert.equal(png.readUInt32BE(16), sheet.frameW * sheet.frames, sheet.key);
    assert.equal(png.readUInt32BE(20), sheet.frameH, sheet.key);
  }
});

test('loader uses every individual frame size; animations preserve fps, loop and frame bounds', () => {
  const queued = [], animations = [];
  const scene = {
    load: { spritesheet: (...args) => queued.push(args) },
    textures: { exists: () => true, get: () => ({ frameTotal: 100 }) },
    anims: {
      exists: () => false, create: a => animations.push(a),
      generateFrameNumbers: (key, range) => ({ key, ...range }),
    },
  };
  loadEnemySheets(scene);
  registerEnemyAnims(scene);
  for (const [i, sheet] of ENEMY_SHEETS.entries()) {
    assert.deepEqual(queued[i], [sheet.key, sheet.path, {
      frameWidth: sheet.frameW, frameHeight: sheet.frameH, endFrame: sheet.frames - 1,
    }]);
    assert.deepEqual(animations[i], {
      key: sheet.key, frames: { key: sheet.key, start: 0, end: sheet.frames - 1 },
      frameRate: sheet.fps, repeat: sheet.loop ? -1 : 0,
    });
  }
  animations.length = 0;
  scene.textures.exists = () => false;
  registerEnemyAnims(scene);
  assert.equal(animations.length, 0);
  scene.textures.exists = () => true;
  scene.textures.get = () => ({ frameTotal: 1 }); // generated single-frame fallback
  registerEnemyAnims(scene);
  assert.equal(animations.length, 0);
});
