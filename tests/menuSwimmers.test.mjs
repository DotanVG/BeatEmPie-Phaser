import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';

const src = readFileSync(new URL('../src/scenes/MainMenuScene.ts', import.meta.url), 'utf8');

test('menu swimmers reset on create so a scene restart can spawn again', () => {
  const create = src.slice(src.indexOf('create(): void'), src.indexOf('update(time'));
  assert.match(create, /this\.swimmers = \[\];/);
  assert.ok(
    create.indexOf('this.swimmers = [];') < create.indexOf('spawnSwimmer'),
    'reset must happen before the spawn timer is armed',
  );
});

test('menu swimmers stay readable, behind chrome, and out of the title and PLAY lanes', () => {
  const alpha = Number(src.match(/const MENU_SWIMMER_ALPHA = ([0-9.]+)/)[1]);
  assert.ok(alpha >= 0.55 && alpha <= 0.75, `alpha ${alpha} should be 0.55-0.75`);
  const spawn = src.slice(src.indexOf('private spawnSwimmer'), src.indexOf('private buildFloatingPies'));
  assert.doesNotMatch(spawn, /setTint/);
  assert.doesNotMatch(spawn, /setAlpha\(0\.24\)/);
  assert.match(spawn, /setAlpha\(MENU_SWIMMER_ALPHA\)/);
  assert.match(spawn, /setDepth\(MENU_SWIMMER_DEPTH\)/);
  assert.match(spawn, /sprite\([^,]+, y, def\.textureKey, 0\)/);
  assert.match(src, /MENU_SWIMMER_DEPTH = DEPTHS\.BACKGROUND \+ 1/);
  assert.match(src, /MENU_CHROME_DEPTH/);

  const block = (name) => {
    const start = src.indexOf(`const ${name}`);
    assert.ok(start >= 0, name);
    const open = src.indexOf('[', start);
    const close = src.indexOf('];', open);
    return src.slice(open, close + 1);
  };
  const bands = `${block('MENU_SWIMMER_BANDS_SMALL')}\n${block('MENU_SWIMMER_BANDS_LARGE')}`
    .matchAll(/\{\s*min:\s*(\d+),\s*max:\s*(\d+)\s*\}/g);
  const ranges = [...bands].map((m) => ({ min: Number(m[1]), max: Number(m[2]) }));
  assert.ok(ranges.length >= 2, 'expected small and large swim lanes');
  // Title typographic bounds ~126-234, PLAY button 490-590.
  for (const band of ranges) {
    const hitsTitle = band.min <= 234 && band.max >= 126;
    const hitsPlay = band.min <= 590 && band.max >= 490;
    assert.equal(hitsTitle, false, `band ${band.min}-${band.max} crosses the title`);
    assert.equal(hitsPlay, false, `band ${band.min}-${band.max} crosses PLAY`);
  }
  assert.match(src, /MENU_SWIMMER_EDGE/);
  assert.match(src, /Fade only at the left\/right edges/);
});
