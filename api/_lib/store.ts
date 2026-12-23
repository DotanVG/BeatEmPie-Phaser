/** One command inside a batch. Only the writes the handlers send in bulk. */
export type StoreOp =
  | { op: 'incr'; key: string }
  /** `nx` only sets a TTL on a key that has none (Redis 7 EXPIRE NX). */
  | { op: 'expire'; key: string; seconds: number; nx?: boolean }
  | { op: 'hset'; key: string; field: string; value: string }
  /** `gt` never replaces a higher or equal score. */
  | { op: 'zadd'; key: string; score: number; member: string; gt?: boolean };

/** Narrow Redis surface the handlers need. Tests use an in-memory implementation. */
export interface LbStore {
  /**
   * Runs the ops in order in a single round trip and returns their raw results
   * (INCR gives the new count). Not atomic: other clients may interleave.
   */
  batch(ops: StoreOp[]): Promise<unknown[]>;
  set(key: string, value: string, exSeconds: number): Promise<void>;
  getdel(key: string): Promise<string | null>;
  zrangeWithScores(key: string, start: number, stop: number): Promise<{ member: string; score: number }[]>;
  zscore(key: string, member: string): Promise<number | null>;
  hmget(key: string, fields: string[]): Promise<(string | null)[]>;
}
