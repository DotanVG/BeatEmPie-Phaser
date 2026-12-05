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
    async get(key) {
      return asString(await db.get(key));
    },
    async set(key, value, exSeconds) {
      await db.set(key, value, { ex: exSeconds });
    },
    async getdel(key) {
      return asString(await db.getdel(key));
    },
    async incr(key) {
      return db.incr(key);
    },
    async pttl(key) {
      return db.pttl(key);
    },
    async expire(key, seconds) {
      await db.expire(key, seconds);
    },
    async zadd(key, score, member, options) {
      return (await db.zadd(key, options?.gt ? { ch: true, gt: true } : { ch: true }, { score, member })) ?? 0;
    },
    async hset(key, field, value) {
      await db.hset(key, { [field]: value });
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
