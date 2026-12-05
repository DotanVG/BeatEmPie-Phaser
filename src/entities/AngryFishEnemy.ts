import { Enemy } from './Enemy';
import { ENEMY_TYPES } from '../data/enemyTypes';
import type { GameScene } from '../scenes/GameScene';
import { EnemyAttackCycle } from './EnemyAttackCycle';

/** Angry Fish — faster and more aggressive, approaches in a zig-zag weave. */
export class AngryFishEnemy extends Enemy {
  private phase = Math.random() * Math.PI * 2;
  readonly attackCycle = new EnemyAttackCycle({ cooldown: 1800, telegraph: 300, attack: 250, recover: 400 });
  private dashAngle = 0;

  override get canContactDamage(): boolean {
    return this.attackCycle.phase !== 'telegraph' && this.attackCycle.phase !== 'recover';
  }

  constructor(scene: GameScene, x: number, y: number) {
    super(scene, x, y, ENEMY_TYPES.angryFish);
  }

  protected override updateAI(deltaMs: number): void {
    this.phase += deltaMs / 100;
    const p = this.gscene.player;
    const changed = this.attackCycle.tick(deltaMs, Math.hypot(p.x - this.x, p.y - this.y) < 280);
    if (changed && this.attackCycle.phase === 'telegraph') {
      this.dashAngle = Math.atan2(p.y - this.y, p.x - this.x);
      this.gscene.effects.ring(this.x, this.y, 90, 0xffb340, 300);
    }
    if (this.attackCycle.phase !== 'approach') {
      this.pose = this.attackCycle.phase === 'telegraph' ? 'windup'
        : this.attackCycle.phase === 'attack' ? 'dash-bite' : 'swim';
      const dashSpeed = this.attackCycle.phase === 'attack' ? this.def.speed * 3 * this.status.speedMultiplier : 0;
      this.setVelocity(Math.cos(this.dashAngle) * dashSpeed, Math.sin(this.dashAngle) * dashSpeed);
      return;
    }
    const ang = Math.atan2(p.y - this.y, p.x - this.x);
    const sp = this.def.speed * this.status.speedMultiplier;
    const wobble = Math.sin(this.phase) * sp * 0.55;
    // forward + perpendicular weave
    this.setVelocity(
      Math.cos(ang) * sp - Math.sin(ang) * wobble,
      Math.sin(ang) * sp + Math.cos(ang) * wobble,
    );
  }
}
