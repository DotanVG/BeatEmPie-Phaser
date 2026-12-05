import type Phaser from 'phaser';
import type { GameScene } from '../scenes/GameScene';
import type { Enemy } from '../entities/Enemy';
import { DEPTHS } from '../game/constants';
import { enemyAssetKey, TEX } from '../utils/assetKeys';

interface Hazard {
  owner: Enemy;
  sprite: Phaser.GameObjects.Sprite;
  remaining: number;
  vx: number;
  vy: number;
  radius: number;
  kind: 'spine' | 'zone' | 'poison-puff';
  damageTimer: number;
}

/** Finite, tick-driven enemy FX and attacks. Scene shutdown owns all sprites. */
export class EnemyHazards {
  private hazards: Hazard[] = [];
  constructor(private scene: GameScene) {}

  private add(owner: Enemy, kind: Hazard['kind'], radius: number, duration: number, vx = 0, vy = 0): void {
    const key = enemyAssetKey(owner.def.id, kind);
    const sprite = this.scene.add.sprite(owner.x, owner.y,
      this.scene.textures.exists(key) ? key : TEX.spark).setDepth(DEPTHS.EFFECT);
    if (this.scene.anims.exists(key)) sprite.play(key);
    if (kind === 'spine') sprite.setRotation(Math.atan2(vy, vx)).setScale(1);
    else sprite.setDisplaySize(radius * 2, radius * 2).setAlpha(0.75);
    this.hazards.push({ owner, sprite, remaining: duration, vx, vy, radius, kind, damageTimer: 0 });
  }

  burstSpines(owner: Enemy): void {
    for (let i = 0; i < 7; i++) {
      const angle = i * Math.PI * 2 / 7;
      this.add(owner, 'spine', 14, 650, Math.cos(angle) * 270, Math.sin(angle) * 270);
    }
  }

  shockZone(owner: Enemy): void { this.add(owner, 'zone', owner.def.bodyRadius * 2, 1000); }
  poisonPuff(owner: Enemy): void { this.add(owner, 'poison-puff', 230, 500); }

  tick(deltaMs: number): void {
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i];
      h.remaining -= deltaMs;
      if (h.remaining <= 0 || !h.owner.isAlive || h.owner.status.isConfused) {
        h.sprite.destroy(); this.hazards.splice(i, 1); continue;
      }
      h.sprite.x += h.vx * deltaMs / 1000;
      h.sprite.y += h.vy * deltaMs / 1000;
      const p = this.scene.player;
      const inside = Math.hypot(p.x - h.sprite.x, p.y - h.sprite.y) < h.radius + (h.kind === 'spine' ? 24 : 0);
      // Poison damage remains the existing single burst, handled by PufferFishEnemy.
      if (!inside || h.kind === 'poison-puff') continue;
      if (h.kind === 'zone') {
        p.applyShockSlow();
        h.damageTimer -= deltaMs;
        if (h.damageTimer > 0) continue;
        h.damageTimer = 500;
      }
      p.takeDamage(h.kind === 'zone' ? 3 : 8, h.sprite.x, h.sprite.y);
      if (h.kind === 'spine') { h.sprite.destroy(); this.hazards.splice(i, 1); }
    }
  }

  destroy(): void {
    for (const h of this.hazards) h.sprite.destroy();
    this.hazards = [];
  }
}
