import type { LbStore } from './store.ts';

/** In-memory Redis stand-in for unit tests. TTL follows the injected clock. */
export class MemoryStore implements LbStore {
  private readonly kv = new Map<string, string>();
  private readonly zsets = new Map<string, Map<string, number>>();
  private readonly deadlines = new Map<string, number>();
  private readonly now: () => number;

  constructor(now: () => number) {
    this.now = now;
  }

  private purge(key: string): void {
    const at = this.deadlines.get(key);
    if (at != null && at <= this.now()) {
      this.kv.delete(key);
      this.zsets.delete(key);
      this.deadlines.delete(key);
    }
  }

  private has(key: string): boolean {
    this.purge(key);
    return this.kv.has(key) || this.zsets.has(key);
  }

  async get(key: string): Promise<string | null> {
    this.purge(key);
    return this.kv.get(key) ?? null;
  }

  async set(key: string, value: string, exSeconds: number): Promise<void> {
    this.kv.set(key, value);
    this.deadlines.set(key, this.now() + exSeconds * 1000);
  }

  async getdel(key: string): Promise<string | null> {
    const value = await this.get(key);
    if (value != null) {
      this.kv.delete(key);
      this.deadlines.delete(key);
    }
    return value;
  }

  async incr(key: string): Promise<number> {
    this.purge(key);
    const current = Number(this.kv.get(key) ?? 0);
    const next = (Number.isFinite(current) ? current : 0) + 1;
    this.kv.set(key, String(next));
    return next;
  }

  async pttl(key: string): Promise<number> {
    if (!this.has(key)) return -2;
    const at = this.deadlines.get(key);
    if (at == null) return -1;
    return at - this.now();
  }

  async expire(key: string, seconds: number): Promise<void> {
    if (!this.has(key)) return;
    this.deadlines.set(key, this.now() + seconds * 1000);
  }

  async zadd(key: string, score: number, member: string): Promise<void> {
    this.purge(key);
    const set = this.zsets.get(key) ?? new Map<string, number>();
    set.set(member, score);
    this.zsets.set(key, set);
  }

  async zcard(key: string): Promise<number> {
    this.purge(key);
    return this.zsets.get(key)?.size ?? 0;
  }

  async zremrangebyrank(key: string, start: number, stop: number): Promise<void> {
    const ranked = this.ranked(key);
    if (ranked.length === 0) return;
    const from = this.clamp(start, ranked.length);
    const to = this.clamp(stop, ranked.length);
    if (from > to) return;
    const set = this.zsets.get(key);
    if (!set) return;
    for (let i = from; i <= to; i++) set.delete(ranked[i].member);
  }

  async zrange(key: string, start: number, stop: number): Promise<string[]> {
    const ranked = this.ranked(key);
    if (ranked.length === 0) return [];
    const from = this.clamp(start, ranked.length);
    const to = this.clamp(stop, ranked.length);
    if (from > to) return [];
    const highFirst = ranked.slice().reverse();
    return highFirst.slice(from, to + 1).map((row) => row.member);
  }

  private ranked(key: string): { member: string; score: number }[] {
    this.purge(key);
    const set = this.zsets.get(key);
    if (!set) return [];
    return [...set.entries()]
      .map(([member, score]) => ({ member, score }))
      .sort((a, b) => a.score - b.score || (a.member < b.member ? -1 : a.member > b.member ? 1 : 0));
  }

  private clamp(index: number, length: number): number {
    const resolved = index < 0 ? index + length : index;
    return Math.max(0, Math.min(length - 1, resolved));
  }
}
