import { Redis } from '@upstash/redis';
import type { LbStore } from './store.ts';

function env(name: string): string {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  return proc?.env?.[name]?.trim() ?? '';
}

/** Marketplace integration names. Values are never logged or returned. */
export function storageConfigured(): boolean {
  return Boolean(env('KV_REST_API_URL') && env('KV_REST_API_TOKEN'));
}

export function kvToken(): string {
  const token = env('KV_REST_API_TOKEN');
  if (!token) throw new Error('leaderboard storage is not configured');
  return token;
}

let client: Redis | null = null;

function redis(): Redis {
  if (!storageConfigured()) throw new Error('leaderboard storage is not configured');
  // fromEnv reads UPSTASH_REDIS_REST_* and falls back to KV_REST_API_URL / KV_REST_API_TOKEN.
  client ??= Redis.fromEnv({ automaticDeserialization: false });
  return client;
}

function asString(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
}

/** Raw clients return an array; deserializing clients return a field map. */
export async function readHashFields(
  db: { hmget(key: string, ...fields: string[]): Promise<unknown> },
  key: string,
  fields: string[],
): Promise<(string | null)[]> {
  if (!fields.length) return [];
  const values = await db.hmget(key, ...fields);
  return fields.map((field, i) => asString(
    Array.isArray(values) ? values[i] : (values as Record<string, unknown> | null)?.[field],
  ));
}

export function upstashStore(): LbStore {
  const db = redis();
  return {
    async batch(ops) {
      if (!ops.length) return [];
      // One HTTP request for the whole list instead of one per command.
      const p = db.pipeline();
      for (const op of ops) {
        if (op.op === 'incr') p.incr(op.key);
        else if (op.op === 'expire') {
          if (op.nx) p.expire(op.key, op.seconds, 'NX');
          else p.expire(op.key, op.seconds);
        } else if (op.op === 'hset') p.hset(op.key, { [op.field]: op.value });
        else p.zadd(op.key, op.gt ? { ch: true, gt: true } : { ch: true }, { score: op.score, member: op.member });
      }
      return p.exec();
    },
    async set(key, value, exSeconds) {
      await db.set(key, value, { ex: exSeconds });
    },
    async getdel(key) {
      return asString(await db.getdel(key));
    },
    async hmget(key, fields) {
      return readHashFields(db, key, fields);
    },
    async zrangeWithScores(key, start, stop) {
      const flat = await db.zrange<(string | number)[]>(key, start, stop, { rev: true, withScores: true });
      const rows: { member: string; score: number }[] = [];
      for (let i = 0; i < flat.length; i += 2) rows.push({ member: String(flat[i]), score: Number(flat[i + 1]) });
      return rows;
    },
    async zscore(key, member) {
      const score = await db.zscore(key, member);
      return score == null ? null : Number(score);
    },
  };
}
