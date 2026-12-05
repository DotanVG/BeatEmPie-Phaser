import type Phaser from 'phaser';
import manifest from '../../public/assets/sprites/enemies/romi/manifest.json' with { type: 'json' };
import { enemyAssetKey } from './assetKeys.ts';

export const ENEMY_SHEETS = manifest.map((entry) => ({
  ...entry,
  key: enemyAssetKey(entry.kind, entry.anim),
  path: `assets/sprites/enemies/romi/${entry.kind}/${entry.anim}.png`,
}));

export function loadEnemySheets(scene: Phaser.Scene): void {
  for (const sheet of ENEMY_SHEETS) {
    scene.load.spritesheet(sheet.key, sheet.path, {
      frameWidth: sheet.frameW, frameHeight: sheet.frameH, endFrame: sheet.frames - 1,
    });
  }
}

export function registerEnemyAnims(scene: Phaser.Scene): void {
  for (const sheet of ENEMY_SHEETS) {
    if (!scene.textures.exists(sheet.key) || scene.anims.exists(sheet.key)
      || scene.textures.get(sheet.key).frameTotal <= sheet.frames) continue;
    scene.anims.create({
      key: sheet.key,
      frames: scene.anims.generateFrameNumbers(sheet.key, { start: 0, end: sheet.frames - 1 }),
      frameRate: sheet.fps, repeat: sheet.loop ? -1 : 0,
    });
  }
}
