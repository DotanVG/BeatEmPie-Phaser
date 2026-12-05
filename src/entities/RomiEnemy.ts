import { Enemy } from './Enemy';
import { EnemyAttackCycle, NEW_ENEMY_ATTACKS } from './EnemyAttackCycle';
import { ENEMY_TYPES } from '../data/enemyTypes';
import { ARENA } from '../game/constants';
import type { GameScene } from '../scenes/GameScene';

type RomiKind = keyof typeof NEW_ENEMY_ATTACKS;
// The lower arena is covered by the pie HUD; keep the floor crawler visible above it.
const CRAWL_Y = ARENA.maxY - 170;

/** Three small attack cycles share timing, while movement and attack payloads stay per kind. */
export class RomiEnemy extends Enemy {
  readonly attackCycle: EnemyAttackCycle;
  private motionPhase = 0;
  private lungeAngle = 0;

  constructor(scene: GameScene, x: number, y: number, private readonly kind: RomiKind) {
    super(scene, x, kind === 'seaUrchin' ? CRAWL_Y : y, ENEMY_TYPES[kind]);
    this.attackCycle = new EnemyAttackCycle(NEW_ENEMY_ATTACKS[kind]);
  }

  override get canContactDamage(): boolean {
    // Coil and recovery are safe windows; the urchin's visible spikes always hurt on contact.
    return this.kind === 'seaUrchin' || this.attackCycle.phase === 'attack';
  }

  protected override updateAI(deltaMs: number): void {
    const p = this.gscene.player;
    const distance = Math.hypot(p.x - this.x, p.y - this.y);
    const changed = this.attackCycle.tick(deltaMs, this.kind !== 'seaSnake' || distance < 260);
    const phase = this.attackCycle.phase;
    this.motionPhase += deltaMs / 240;
    if (changed && phase === 'telegraph') {
      this.lungeAngle = Math.atan2(p.y - this.y, p.x - this.x);
      this.gscene.effects.ring(this.x, this.y, this.kind === 'jellyfish' ? this.def.bodyRadius * 2 : 100,
        this.kind === 'jellyfish' ? 0x8ff5ff : 0xffb340, this.attackCycle.timing.telegraph);
    }
    if (changed && phase === 'attack') {
      if (this.kind === 'seaUrchin') this.gscene.enemyHazards.burstSpines(this);
      if (this.kind === 'jellyfish') this.gscene.enemyHazards.shockZone(this);
    }

    if (phase === 'approach') {
      if (this.kind === 'seaUrchin') {
        this.setVelocity(Math.sign(p.x - this.x) * this.def.speed * this.status.speedMultiplier, 0);
      } else {
        const angle = Math.atan2(p.y - this.y, p.x - this.x);
        const speed = this.def.speed * this.status.speedMultiplier;
        const wobble = Math.sin(this.motionPhase) * (this.kind === 'seaSnake' ? 60 : 32);
        this.setVelocity(Math.cos(angle) * speed - (this.kind === 'seaSnake' ? Math.sin(angle) * wobble : 0),
          Math.sin(angle) * speed + Math.cos(angle) * wobble);
      }
    } else {
      this.setVelocity(0, 0);
      if (this.kind === 'seaSnake' && phase === 'attack') {
        this.setVelocity(Math.cos(this.lungeAngle) * 600 * this.status.speedMultiplier,
          Math.sin(this.lungeAngle) * 600 * this.status.speedMultiplier);
      }
      const poses = this.kind === 'seaUrchin' ? ['puff-telegraph', 'burst', 'crawl']
        : this.kind === 'seaSnake' ? ['coil', 'lunge', 'recover'] : ['charge-glow', 'shock', 'bob'];
      this.pose = poses[phase === 'telegraph' ? 0 : phase === 'attack' ? 1 : 2];
    }
    if (this.kind === 'seaUrchin') this.y = CRAWL_Y;
    else this.y = Math.max(ARENA.minY, Math.min(ARENA.maxY, this.y));
  }
}
