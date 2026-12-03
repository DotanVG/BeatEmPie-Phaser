/**
 * Preview and Production share one Upstash database. Every Redis key is
 * namespaced so a preview or local submit cannot land on the live board.
 * `production` is the only value that writes `prod:`. Preview, development,
 * and a missing VERCEL_ENV (local) all use `preview:`.
 */
export function keyPrefix(vercelEnv: string | undefined): 'prod:' | 'preview:' {
  return vercelEnv === 'production' ? 'prod:' : 'preview:';
}

export function keyPrefixFromEnv(): 'prod:' | 'preview:' {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  return keyPrefix(proc?.env?.VERCEL_ENV);
}
