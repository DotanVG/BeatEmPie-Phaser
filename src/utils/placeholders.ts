import Phaser from 'phaser';
import { TEX } from './assetKeys';
import { ENEMY_SHEETS } from './enemyAnims';
import { PIE_TYPES } from '../data/pieTypes';
import { GAME_WIDTH, GAME_HEIGHT, COLORS } from '../game/constants';

/**
 * Generates non-shipped textures and fallbacks for failed artwork at load time.
 * Shipped player, pie and enemy textures are left intact.
 */
export function generatePlaceholderTextures(scene: Phaser.Scene): void {
  const g = scene.make.graphics({ x: 0, y: 0 }, false);

  const flush = (key: string, w: number, h: number) => {
    if (!scene.textures.exists(key)) g.generateTexture(key, w, h);
    g.clear();
  };

  // ---- Background gradient -------------------------------------------------
  g.fillGradientStyle(COLORS.bgTop, COLORS.bgTop, COLORS.bgBottom, COLORS.bgBottom, 1);
  g.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
  flush(TEX.bgGradient, GAME_WIDTH, GAME_HEIGHT);

  // ---- Game cursor (gold reticle: ring + dot + ticks, dark outline) --------
  g.lineStyle(7, 0x0b0d2b, 0.9);
  g.strokeCircle(28, 28, 17);
  g.lineStyle(4, 0xffe08a, 1);
  g.strokeCircle(28, 28, 17);
  g.fillStyle(0x0b0d2b, 0.9);
  g.fillCircle(28, 28, 5.5);
  g.fillStyle(0xffe08a, 1);
  g.fillCircle(28, 28, 3.5);
  g.lineStyle(4, 0xffe08a, 1);
  g.beginPath();
  const tick: Array<[number, number, number, number]> = [
    [28, 2, 28, 12], [28, 44, 28, 54], [2, 28, 12, 28], [44, 28, 54, 28],
  ];
  for (const [x1, y1, x2, y2] of tick) {
    g.moveTo(x1, y1);
    g.lineTo(x2, y2);
  }
  g.strokePath();
  flush(TEX.cursor, 56, 56);

  // ---- Soft drop shadow (stacked ellipses) ---------------------------------
  for (let i = 6; i >= 1; i--) {
    g.fillStyle(0x000000, 0.06);
    g.fillEllipse(60, 20, (i / 6) * 120, (i / 6) * 40);
  }
  flush(TEX.shadow, 120, 40);

  // ---- Particle (round) + spark (diamond) ----------------------------------
  g.fillStyle(0xffffff, 1);
  g.fillCircle(8, 8, 8);
  flush(TEX.particle, 16, 16);

  g.fillStyle(0xffffff, 1);
  g.beginPath();
  g.moveTo(8, 0);
  g.lineTo(16, 8);
  g.lineTo(8, 16);
  g.lineTo(0, 8);
  g.closePath();
  g.fillPath();
  flush(TEX.spark, 16, 16);

  // ---- Warning reticle (rings) ---------------------------------------------
  g.lineStyle(8, 0xffffff, 1);
  g.strokeCircle(128, 128, 110);
  g.lineStyle(4, 0xffffff, 0.6);
  g.strokeCircle(128, 128, 70);
  g.fillStyle(0xffffff, 1);
  g.fillCircle(128, 128, 10);
  flush(TEX.warning, 256, 256);

  // ---- Chocolate puddle blob -----------------------------------------------
  g.fillStyle(0xffffff, 1);
  g.fillEllipse(100, 60, 190, 100);
  g.fillEllipse(40, 40, 60, 44);
  g.fillEllipse(160, 78, 56, 40);
  flush(TEX.puddle, 200, 120);

  // ---- Ice crystal (frozen enemies get encased; tinted + translucent at use) --
  g.fillStyle(0xffffff, 1);
  g.beginPath();
  g.moveTo(60, 2);
  g.lineTo(104, 22);
  g.lineTo(116, 66);
  g.lineTo(92, 112);
  g.lineTo(30, 114);
  g.lineTo(6, 62);
  g.lineTo(18, 20);
  g.closePath();
  g.fillPath();
  // Facet lines for a crystal look.
  g.lineStyle(4, 0xdff4ff, 0.9);
  g.beginPath();
  g.moveTo(60, 2);
  g.lineTo(52, 60);
  g.lineTo(30, 114);
  g.moveTo(104, 22);
  g.lineTo(52, 60);
  g.moveTo(52, 60);
  g.lineTo(92, 112);
  g.strokePath();
  flush(TEX.ice, 122, 118);

  // ---- Fire trail tile ------------------------------------------------------
  g.fillStyle(0xffffff, 1);
  g.fillEllipse(32, 40, 56, 36);
  g.beginPath();
  g.moveTo(32, 4);
  g.lineTo(48, 36);
  g.lineTo(16, 36);
  g.closePath();
  g.fillPath();
  flush(TEX.fireTrail, 64, 64);

  // ---- Ground crack ---------------------------------------------------------
  g.lineStyle(6, 0x000000, 0.55);
  g.beginPath();
  g.moveTo(150, 90);
  for (let a = 0; a < 8; a++) {
    const ang = (a / 8) * Math.PI * 2;
    g.moveTo(150, 90);
    g.lineTo(150 + Math.cos(ang) * 140, 90 + Math.sin(ang) * 80);
  }
  g.strokePath();
  flush(TEX.groundCrack, 300, 180);

  // ---- Homing lock reticle --------------------------------------------------
  g.lineStyle(6, 0xff5a8a, 1);
  g.strokeRect(14, 14, 68, 68);
  g.lineStyle(6, 0xff5a8a, 1);
  // corner ticks
  const ticks: Array<[number, number, number, number]> = [
    [8, 8, 30, 8], [8, 8, 8, 30],
    [88, 8, 66, 8], [88, 8, 88, 30],
    [8, 88, 30, 88], [8, 88, 8, 66],
    [88, 88, 66, 88], [88, 88, 88, 66],
  ];
  g.beginPath();
  for (const [x1, y1, x2, y2] of ticks) {
    g.moveTo(x1, y1);
    g.lineTo(x2, y2);
  }
  g.strokePath();
  flush(TEX.lock, 96, 96);

  // ---- Pickup star ----------------------------------------------------------
  g.fillStyle(0xffe08a, 1);
  drawStar(g, 24, 24, 5, 22, 10);
  flush(TEX.pickup, 48, 48);

  // Generate a single-frame fallback only if a Romi sheet failed to load.
  for (const sheet of ENEMY_SHEETS) {
    if (scene.textures.exists(sheet.key)) continue;
    g.fillStyle(sheet.kind === 'bossWhale' ? 0x8a5ad6 : 0x8fd8e8, 1);
    g.fillEllipse(sheet.frameW / 2, sheet.frameH / 2, sheet.frameW * 0.55, sheet.frameH * 0.4);
    flush(sheet.key, sheet.frameW, sheet.frameH);
  }

  // ---- Pies (one texture per pie, in its own colour) -----------------------
  for (const pie of PIE_TYPES) {
    drawPie(g, pie.color);
    flush(pie.assetKey, 64, 64);
  }

  g.destroy();
}

function drawStar(
  g: Phaser.GameObjects.Graphics,
  cx: number,
  cy: number,
  points: number,
  outer: number,
  inner: number,
): void {
  g.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.closePath();
  g.fillPath();
}

function drawPie(g: Phaser.GameObjects.Graphics, color: number): void {
  // Filling dome
  g.fillStyle(color, 1);
  g.fillCircle(32, 28, 21);
  // Crust base
  g.fillStyle(0xd9a066, 1);
  g.fillRoundedRect(6, 34, 52, 22, 7);
  // Crust lattice hint
  g.fillStyle(0xe8b87a, 1);
  g.fillRect(6, 34, 52, 5);
  // Shine
  g.fillStyle(0xffffff, 0.5);
  g.fillCircle(24, 22, 4);
}
