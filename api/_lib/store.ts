/** Narrow Redis surface the handlers need. Tests use an in-memory implementation. */
export interface LbStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, exSeconds: number): Promise<void>;
  getdel(key: string): Promise<string | null>;
  incr(key: string): Promise<number>;
  /** Milliseconds of remaining TTL. -1 if the key has no expiry, -2 if it is missing. */
  pttl(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<void>;
  zadd(key: string, score: number, member: string): Promise<void>;
  zcard(key: string): Promise<number>;
  zremrangebyrank(key: string, start: number, stop: number): Promise<void>;
  /** Highest score first, same as ZRANGE REV. */
  zrange(key: string, start: number, stop: number): Promise<string[]>;
}
