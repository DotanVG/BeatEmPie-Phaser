import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { MUSIC_FILES, musicSources } from '../src/utils/assetKeys.ts';

const musicPath = 'assets/audio/music/bgm_gameplay_calm.ogg';
const calm = 'bgm-gameplay-calm';
const boss = 'bgm-boss';
const text = readFileSync(new URL('../src/systems/AudioSystem.ts', import.meta.url), 'utf8');
const source = ts.transpileModule(text, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ES2020 },
}).outputText.replace(/^import .*;\r?\n/gm, '').replace('export class AudioSystem', 'globalThis.AudioSystem = class AudioSystem');

function cabinetAudio(muted = false) {
  const pending = new Map();
  const loaded = new Set();
  const played = [];
  const loader = new EventEmitter();
  Object.assign(loader, {
    audio(key, path) { pending.set(key, path); },
    start() {},
    complete(key) {
      assert.ok(pending.delete(key), 'missing request on the active loader');
      loaded.add(key);
      this.emit('filecomplete-audio-' + key);
    },
  });
  const sandbox = {
    SaveSystem: { load: () => ({ musicVolume: 0.5, sfxVolume: 0.7, muted }), patch() {} },
    musicSources, MUSIC_FILES,
  };
  vm.runInNewContext(source, sandbox);
  const scene = {
    cache: { audio: { exists: (key) => loaded.has(key) } },
    load: loader,
    sound: { add: (key, cfg) => ({ play() { played.push([key, cfg.loop]); this.isPlaying = true; } }) },
    tweens: { add() {} },
  };
  return { audio: new sandbox.AudioSystem(scene), loader, pending, played };
}

test('cabinet gameplay requests and plays its first soundtrack without a menu loader', () => {
  const { audio, loader, pending, played } = cabinetAudio();
  audio.playMusic(calm);
  assert.deepEqual(pending.get(calm), [musicPath, 'assets/audio/music/bgm_gameplay_calm.mp3']);
  assert.deepEqual(played, []);
  loader.complete(calm);
  assert.deepEqual(played, [[calm, true]]);
});

test('late tracks cannot replace a newer request or undo a stop', () => {
  const { audio, loader, played } = cabinetAudio();
  audio.playMusic(calm);
  audio.playMusic(boss, false);
  loader.complete(calm);
  assert.deepEqual(played, []);
  audio.stopMusic();
  loader.complete(boss);
  assert.deepEqual(played, []);
});

test('mute prevents a request and cancels pending playback', () => {
  const muted = cabinetAudio(true);
  muted.audio.playMusic(calm);
  assert.equal(muted.pending.size, 0);
  const { audio, loader, played } = cabinetAudio();
  audio.playMusic(calm);
  audio.setMuted(true);
  loader.complete(calm);
  assert.deepEqual(played, []);
});

test('every soundtrack offers Vorbis and MP3 alternatives from the same asset directory', () => {
  for (const path of Object.values(MUSIC_FILES)) {
    const [ogg, mp3] = musicSources(path);
    assert.equal(ogg, path);
    assert.match(mp3, /[.]mp3$/);
    assert.equal(ogg.slice(0, -4), mp3.slice(0, -4));
    for (const source of [ogg, mp3]) {
      assert.equal(existsSync(new URL('../public/' + source, import.meta.url)), true, source);
    }
  }
});
