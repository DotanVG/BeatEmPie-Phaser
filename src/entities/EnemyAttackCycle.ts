export type AttackPhase = 'approach' | 'telegraph' | 'attack' | 'recover';
export interface AttackTiming {
  cooldown: number;
  telegraph: number;
  attack: number;
  recover: number;
}

export const NEW_ENEMY_ATTACKS = {
  seaUrchin: { cooldown: 2875, telegraph: 375, attack: 250, recover: 500 },
  seaSnake: { cooldown: 1800, telegraph: 500, attack: 250, recover: 250 },
  jellyfish: { cooldown: 1000, telegraph: 600, attack: 1000, recover: 400 },
} satisfies Record<string, AttackTiming>;

/** Tick-driven attacks: one transition per tick guarantees a visible telegraph even after a long frame. */
export class EnemyAttackCycle {
  phase: AttackPhase = 'approach';
  remaining: number;
  readonly timing: AttackTiming;
  constructor(timing: AttackTiming) {
    this.timing = timing;
    this.remaining = timing.cooldown;
  }

  tick(deltaMs: number, inRange = true): boolean {
    this.remaining = Math.max(0, this.remaining - deltaMs);
    if (this.remaining > 0 || deltaMs <= 0) return false;
    switch (this.phase) {
      case 'approach':
        if (!inRange) return false;
        this.phase = 'telegraph'; this.remaining = this.timing.telegraph; break;
      case 'telegraph':
        this.phase = 'attack'; this.remaining = this.timing.attack; break;
      case 'attack':
        this.phase = 'recover'; this.remaining = this.timing.recover; break;
      case 'recover':
        this.phase = 'approach'; this.remaining = this.timing.cooldown; break;
    }
    return true;
  }
}
