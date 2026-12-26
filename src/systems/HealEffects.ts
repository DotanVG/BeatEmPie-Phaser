import Phaser from 'phaser';
import { COLORS, DEPTHS } from '../game/constants';
import { TEX } from '../utils/assetKeys';

// Match the unchanged maximum lifetime of the green +30 HP text.
const DURATION_MS = 760;

export class HealEffects {
  private readonly back: Phaser.GameObjects.Graphics;
  private readonly sparkles: Phaser.GameObjects.Graphics;
  private readonly outline: Phaser.GameObjects.Image;
  private readonly wash: Phaser.GameObjects.Image;
  private tween?: Phaser.Tweens.Tween;

  constructor(private readonly scene: Phaser.Scene) {
    this.back = scene.add.graphics().setDepth(DEPTHS.PLAYER - 1).setVisible(false);
    this.sparkles = scene.add.graphics().setDepth(DEPTHS.PLAYER + 1).setVisible(false);
    this.outline = scene.add.image(0, 0, TEX.shushkiIdle).setDepth(DEPTHS.PLAYER - 1).setVisible(false)
      .setTint(COLORS.good).setTintMode(Phaser.TintModes.FILL);
    this.wash = scene.add.image(0, 0, TEX.shushkiIdle).setDepth(DEPTHS.PLAYER + 1).setVisible(false)
      .setTint(0xadf7cb).setTintMode(Phaser.TintModes.FILL);
  }

  play(player: Phaser.GameObjects.Sprite): void {
    this.tween?.remove();
    this.back.setVisible(true);
    this.sparkles.setVisible(true);
    this.tween = this.scene.tweens.addCounter({
      from: 0, to: 1, duration: DURATION_MS,
      // Arcade Physics writes the final sprite position during POST_UPDATE.
      // Sample it after that write so the rim stays aligned while running.
      onUpdate: tween => {
        this.scene.events.once(Phaser.Scenes.Events.POST_UPDATE, () => {
          if (this.tween === tween) this.draw(player, tween.getValue() ?? 0);
        });
      },
      onComplete: () => {
        this.back.clear().setVisible(false);
        this.sparkles.clear().setVisible(false);
        this.outline.setVisible(false);
        this.wash.setVisible(false);
        this.tween = undefined;
      },
    });
    this.draw(player, 0);
  }

  private draw(player: Phaser.GameObjects.Sprite, progress: number): void {
    const back = this.back.clear();
    const g = this.sparkles.clear();
    if (!player.active || !player.visible || player.alpha === 0) {
      this.outline.setVisible(false);
      this.wash.setVisible(false);
      return;
    }
    // Keep combat's own tint, opacity, animation and invulnerability state
    // untouched. These two render-only copies follow the current sprite frame.
    const highlight = Math.sin(Math.PI * progress) * player.alpha;
    for (const image of [this.outline, this.wash]) {
      image.setTexture(player.texture.key, player.frame.name)
        .setPosition(player.x, player.y)
        .setOrigin(player.originX, player.originY)
        .setFlip(player.flipX, player.flipY)
        .setRotation(player.rotation)
        .setVisible(highlight > 0);
    }
    this.outline.setScale(player.scaleX * 1.05, player.scaleY * 1.045).setAlpha(highlight * 0.32);
    this.wash.setScale(player.scaleX, player.scaleY).setAlpha(highlight * 0.075);
    const x = player.x;
    const foot = player.y + player.displayHeight * 0.46;

    // Two thin concentric wavefronts, foreshortened onto the floor.
    for (let ring = 0; ring < 2; ring++) {
      const t = (progress - ring * 0.13) / 0.64;
      if (t <= 0 || t >= 1) continue;
      const radius = 13 + 91 * (1 - (1 - t) ** 2);
      const alpha = Math.sin(Math.PI * Math.min(1, t * 1.9)) * (1 - t) * player.alpha;
      back.lineStyle(5, COLORS.good, alpha * 0.19);
      back.strokeEllipse(x, foot - 2, radius * 2, radius * 0.45, 32);
      back.lineStyle(2.4, 0xadf7cb, alpha * 0.74);
      back.strokeEllipse(x, foot - 2, radius * 2, radius * 0.45, 32);
    }

    // Uneven translucent facets taper independently so the beam reads as
    // light behind Shushki, not a solid green overlay on the sprite.
    const glow = Math.sin(Math.PI * Math.min(1, progress * 1.25)) * player.alpha;
    for (let beam = 0; beam < 5; beam++) {
      const root = x + (beam - 2) * 13;
      const height = (159 + beam * 9 + (beam % 2) * 33) * (0.78 + progress * 0.25);
      const tips = root + Math.sin(beam * 2 + progress * 4) * 16;
      back.fillStyle(beam % 2 ? 0xadf7cb : COLORS.good, glow * (beam === 2 ? 0.13 : 0.075));
      back.fillTriangle(root - 22, foot - 1, root + 22, foot - 1, tips + 4, foot - height);
      back.fillTriangle(root - 16, foot - 32, root + 16, foot - 32, tips - 12, foot - height * 0.8);
    }

    for (let index = 0; index < 10; index++) {
      const side = index % 2 === 0 ? 1 : -1;
      const t = (progress - (index % 5) * 0.055) / 0.73;
      if (t <= 0 || t >= 1) continue;
      const spread = 61 + (index % 3) * 13;
      const sx = x + side * spread + Math.sin(index * 2.7 + t * 6) * (8 + 5 * t);
      const sy = foot - 20 - (100 + (index % 4) * 15) * t;
      const pulse = 0.56 + 0.44 * Math.sin(index * 1.8 + t * 17) ** 2;
      const alpha = Math.sin(Math.PI * t) * pulse * player.alpha;
      const size = (3.6 + (index % 3) * 1.2) * (0.82 + pulse * 0.2);
      g.fillStyle(COLORS.good, alpha * 0.20);
      g.fillCircle(sx, sy, size * 1.7);
      g.fillStyle(0xadf7cb, alpha * 0.86);
      g.fillTriangle(sx, sy - size, sx - size * 0.58, sy, sx + size * 0.58, sy);
      g.fillTriangle(sx, sy + size, sx - size * 0.58, sy, sx + size * 0.58, sy);
    }

    for (let flare = 0; flare < 3; flare++) {
      const t = (progress - 0.12 - flare * 0.11) / 0.36;
      if (t <= 0 || t >= 1) continue;
      const sx = x + (flare === 1 ? -1 : 1) * (94 + flare * 9);
      const sy = foot - 70 - flare * 23;
      const peak = Math.sin(Math.PI * Math.min(1, t * 2.25)) * player.alpha;
      const size = 5 + 5 * peak;
      g.fillStyle(0xadf7cb, peak * 0.69);
      g.fillTriangle(sx, sy - size, sx - 1.7, sy + 1.7, sx + 1.7, sy + 1.7);
      g.fillTriangle(sx, sy + size, sx - 1.7, sy - 1.7, sx + 1.7, sy - 1.7);
      g.fillTriangle(sx - size * 0.8, sy, sx + 1.7, sy + 1.7, sx + 1.7, sy - 1.7);
      g.fillTriangle(sx + size * 0.8, sy, sx - 1.7, sy + 1.7, sx - 1.7, sy - 1.7);
      g.fillStyle(0xd4ffeb, Math.sin(Math.PI * t) * player.alpha * 0.7);
      for (let spark = 0; spark < 4; spark++) {
        const angle = spark * Math.PI / 2 + Math.PI / 4;
        const reach = 5 + 24 * t;
        g.fillRect(sx + Math.cos(angle) * reach, sy + Math.sin(angle) * reach - 7 * t, 2.4, 2.4);
      }
    }

    // A small late hand-off: mint flecks peel away from both sprite edges
    // rather than making a second full-screen impact or another ring.
    for (let index = 0; index < 8; index++) {
      const row = index >> 1;
      const t = (progress - 0.42 - row * 0.033) / 0.37;
      if (t <= 0 || t >= 1) continue;
      const side = index % 2 === 0 ? 1 : -1;
      const distance = 1 - (1 - t) ** 2;
      const px = x + side * (player.displayWidth * 0.19 + (44 + row * 10) * distance);
      const py = foot - 42 - row * 28 - (14 + row * 6) * t;
      const alpha = Math.sin(Math.PI * t) * player.alpha;
      g.lineStyle(2, COLORS.good, alpha * 0.35);
      g.lineBetween(px - side * (6 - 4 * t), py + 2, px, py);
      g.fillStyle(0xd4ffeb, alpha * 0.82);
      g.fillRect(px - 1.4, py - 1.4, 2.8, 2.8);
    }
  }
}
