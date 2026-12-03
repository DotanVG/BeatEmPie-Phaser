const LABEL = 'beatempie-leaderboard-v1';

function bytesToHex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return bytesToHex(sig);
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
}

/**
 * Signing key derived from the Marketplace token. No extra env var.
 * HMAC(key = KV_REST_API_TOKEN, message = fixed label).
 */
export async function deriveSigningSecret(kvToken: string): Promise<string> {
  return hmacHex(kvToken, LABEL);
}

export async function ipHash(secret: string, ip: string): Promise<string> {
  return (await hmacHex(secret, `ip:${ip}`)).slice(0, 32);
}

/** Signed `runId.issuedAt.hmac`. The hmac covers runId and issuedAt only. */
export async function signToken(secret: string, runId: string, issuedAt: number): Promise<string> {
  const message = `${runId}.${issuedAt}`;
  const sig = await hmacHex(secret, message);
  return `${message}.${sig}`;
}

export async function readToken(
  secret: string,
  token: string,
): Promise<{ runId: string; issuedAt: number } | null> {
  if (typeof token !== 'string' || token.length > 200) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [runId, issuedRaw, sig] = parts;
  if (!runId || !/^[0-9a-f-]{36}$/i.test(runId)) return null;
  if (!issuedRaw || !/^\d{10,16}$/.test(issuedRaw)) return null;
  if (!sig || !/^[0-9a-f]{64}$/.test(sig)) return null;
  const issuedAt = Number(issuedRaw);
  const expected = await hmacHex(secret, `${runId}.${issuedAt}`);
  if (!timingSafeEqual(expected, sig)) return null;
  return { runId, issuedAt };
}
