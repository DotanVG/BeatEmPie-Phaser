import Phaser from 'phaser';
import { Enemy } from './Enemy';
import { ENEMY_TYPES } from '../data/enemyTypes';
import { AUDIO } from '../utils/assetKeys';
import type { GameScene } from '../scenes/GameScene';

type PufferState = 'approach' | 'charging' | 'cooldown';

/**
 * Puffer Fish — slow approacher that telegraphs (expands), then bursts a radial
 * shockwave damaging the player if too close. Can be frozen/confused mid-charge.
 */
export class PufferFishEnemy extends Enemy {
  private pufferState: PufferState = 'approach';
  private timer = 0;
  private readonly triggerRange = 200;
  private readonly burstRange = 230;

  constructor(scene: GameScene, x: number, y: number) {
    super(scene, x, y, ENEMY_TYPES.pufferFish);
  }

  protected override updateAI(deltaMs: number): void {
    const p = this.gscene.player;
    const dist = Phaser.Math.Distance.Between(this.x, this.y, p.x, p.y);

    if (this.pufferState === 'approach') {
      if (dist < this.triggerRange) this.beginCharge();
      else this.moveToward(p.x, p.y);
    } else if (this.pufferState === 'charging') {
      this.pose = this.timer > 850 - 5 / 12 * 1000 ? 'inflate' : 'inflated-idle';
      this.setVelocity(0, 0);
      this.timer -= deltaMs;
      if (this.timer <= 0) this.burst();
    } else {
      this.pose = this.timer > 1200 ? 'deflate' : 'swim';
      this.timer -= deltaMs;
      this.moveToward(p.x, p.y, 0.35);
      if (this.timer <= 0) this.pufferState = 'approach';
    }
  }

  private beginCharge(): void {
    this.pufferState = 'charging';
    this.timer = 850;
    this.gscene.audio.playSfx(AUDIO.fire, 0.5);
    this.pose = 'inflate';
    this.setVelocity(0, 0);
  }

  private burst(): void {
    this.gscene.enemyHazards.poisonPuff(this);
    this.pose = 'deflate';
    this.gscene.effects.shake('small');

    const p = this.gscene.player;
    if (Phaser.Math.Distance.Between(this.x, this.y, p.x, p.y) < this.burstRange) {
      p.takeDamage(this.def.contactDamage, this.x, this.y);
    }

    this.pufferState = 'cooldown';
    this.timer = 1500;
  }
}
