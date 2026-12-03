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
    async zadd(key, score, member) {
      await db.zadd(key, { score, member });
    },
    async zcard(key) {
      return db.zcard(key);
    },
    async zremrangebyrank(key, start, stop) {
      await db.zremrangebyrank(key, start, stop);
    },
    async zrange(key, start, stop) {
      const rows = await db.zrange<string[]>(key, start, stop, { rev: true });
      return rows.map((row) => (typeof row === 'string' ? row : JSON.stringify(row)));
    },
  };
}
