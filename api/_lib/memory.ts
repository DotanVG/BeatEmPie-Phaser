import type { LbStore, StoreOp } from './store.ts';

/** In-memory Redis stand-in for unit tests. TTL follows the injected clock. */
export class MemoryStore implements LbStore {
  private readonly kv = new Map<string, string>();
  private readonly zsets = new Map<string, Map<string, number>>();
  private readonly deadlines = new Map<string, number>();
  private readonly hashes = new Map<string, Map<string, string>>();
  private readonly now: () => number;

  constructor(now: () => number) {
    this.now = now;
  }

  private purge(key: string): void {
    const at = this.deadlines.get(key);
    if (at != null && at <= this.now()) {
      this.kv.delete(key);
      this.zsets.delete(key);
      this.hashes.delete(key);
      this.deadlines.delete(key);
    }
  }

  private has(key: string): boolean {
    this.purge(key);
    return this.kv.has(key) || this.zsets.has(key) || this.hashes.has(key);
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

  async expire(key: string, seconds: number, nx = false): Promise<void> {
    if (!this.has(key)) return;
    if (nx && this.deadlines.has(key)) return;
    this.deadlines.set(key, this.now() + seconds * 1000);
  }

  /** Counts round trips so tests can pin the fast path. */
  batches = 0;

  async batch(ops: StoreOp[]): Promise<unknown[]> {
    this.batches++;
    const results: unknown[] = [];
    for (const op of ops) {
      if (op.op === 'incr') results.push(await this.incr(op.key));
      else if (op.op === 'expire') results.push(await this.expire(op.key, op.seconds, op.nx));
      else if (op.op === 'hset') results.push(await this.hset(op.key, op.field, op.value));
      else results.push(await this.zadd(op.key, op.score, op.member, { gt: op.gt ?? false }));
    }
    return results;
  }

  async zadd(key: string, score: number, member: string, options?: { gt: boolean }): Promise<number> {
    this.purge(key);
    const set = this.zsets.get(key) ?? new Map<string, number>();
    const previous = set.get(member);
    if (options?.gt && previous != null && previous >= score) return 0;
    set.set(member, score);
    this.zsets.set(key, set);
    return previous === score ? 0 : 1;
  }

  async hset(key: string, field: string, value: string): Promise<void> {
    this.purge(key);
    const hash = this.hashes.get(key) ?? new Map<string, string>();
    hash.set(field, value);
    this.hashes.set(key, hash);
  }

  async hmget(key: string, fields: string[]): Promise<(string | null)[]> {
    this.purge(key);
    return fields.map((field) => this.hashes.get(key)?.get(field) ?? null);
  }

  async zrangeWithScores(key: string, start: number, stop: number): Promise<{ member: string; score: number }[]> {
    const rows = this.ranked(key).reverse();
    return rows.slice(start, stop < 0 ? stop + rows.length + 1 : stop + 1);
  }

  async zscore(key: string, member: string): Promise<number | null> {
    this.purge(key);
    return this.zsets.get(key)?.get(member) ?? null;
  }

  private ranked(key: string): { member: string; score: number }[] {
    this.purge(key);
    const set = this.zsets.get(key);
    if (!set) return [];
    return [...set.entries()]
      .map(([member, score]) => ({ member, score }))
      .sort((a, b) => a.score - b.score || (a.member < b.member ? -1 : a.member > b.member ? 1 : 0));
  }

}
