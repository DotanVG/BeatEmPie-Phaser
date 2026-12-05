/** Narrow Redis surface the handlers need. Tests use an in-memory implementation. */
export interface LbStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, exSeconds: number): Promise<void>;
  getdel(key: string): Promise<string | null>;
  incr(key: string): Promise<number>;
  /** Milliseconds of remaining TTL. -1 if the key has no expiry, -2 if it is missing. */
  pttl(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<void>;
  /** Returns added/changed members (CH). GT never replaces a higher or equal score. */
  zadd(key: string, score: number, member: string, options?: { gt: boolean }): Promise<number>;
  zrangeWithScores(key: string, start: number, stop: number): Promise<{ member: string; score: number }[]>;
  zscore(key: string, member: string): Promise<number | null>;
  hset(key: string, field: string, value: string): Promise<void>;
  hmget(key: string, fields: string[]): Promise<(string | null)[]>;
}
