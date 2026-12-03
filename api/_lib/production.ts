import type { HandlerDeps } from './handlers.ts';
import { keyPrefixFromEnv } from './prefix.ts';
import { deriveSigningSecret } from './token.ts';
import { kvToken, upstashStore } from './upstash.ts';

let pending: Promise<HandlerDeps> | null = null;

async function create(): Promise<HandlerDeps> {
  const secret = await deriveSigningSecret(kvToken());
  return { store: upstashStore(), secret, now: () => Date.now(), prefix: keyPrefixFromEnv() };
}

export function productionDeps(): Promise<HandlerDeps> {
  if (!pending) {
    pending = create().catch((error: unknown) => {
      pending = null;
      throw error instanceof Error && error.message === 'leaderboard storage is not configured'
        ? error
        : new Error('leaderboard storage is not configured');
    });
  }
  return pending;
}
