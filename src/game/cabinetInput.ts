export const BEAT_ARCADE = {
  primary: 1,
  dash: 2,
  cycle: 4,
} as const;

const TRUSTED_PARENT_ORIGINS = new Set([
  'https://dotanv.vercel.app',
  'https://dotanv-git-staging-dotanvgs-projects.vercel.app',
]);
const UUID = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const DEADMAN_MS = 400;

export function cabinetParent(search: string, referrer: string, framed: boolean): string | null {
  if (!framed || new URLSearchParams(search).get('cabinet') !== '1') return null;
  try {
    const origin = new URL(referrer).origin;
    return TRUSTED_PARENT_ORIGINS.has(origin) ? origin : null;
  } catch {
    return null;
  }
}

type CabinetState = { x: number; y: number; pressed: number };
type ProbeReady = { type: 'dv-arcade'; v: 1; kind: 'input-ready'; nonce: string };
const NEUTRAL: CabinetState = { x: 0, y: 0, pressed: 0 };

export function createCabinetReceiver() {
  let nonce = '';
  let sequence = -1;
  let mask = 0;
  let x = 0;
  let y = 0;
  let pressed = 0;
  let last = -Infinity;

  const neutralize = () => {
    x = y = pressed = 0;
    last = -Infinity;
  };

  return {
    neutralize,
    receive(message: unknown, now: number): ProbeReady | null {
      if (!message || typeof message !== 'object') return null;
      const { type, v, kind, nonce: incoming, sequence: next, x: dx, y: dy, buttons } = message as Record<string, unknown>;
      if (type !== 'dv-arcade' || v !== 1 || typeof incoming !== 'string' || !UUID.test(incoming)) return null;
      if (kind === 'input-probe') {
        if (incoming !== nonce) {
          nonce = incoming;
          sequence = -1;
          mask = 0;
          neutralize();
        }
        return { type: 'dv-arcade', v: 1, kind: 'input-ready', nonce };
      }
      if (kind !== 'input-state' || incoming !== nonce || typeof next !== 'number' || !Number.isSafeInteger(next) || next <= sequence ||
        typeof dx !== 'number' || !Number.isFinite(dx) || Math.abs(dx) > 1 ||
        typeof dy !== 'number' || !Number.isFinite(dy) || Math.abs(dy) > 1 ||
        typeof buttons !== 'number' || !Number.isInteger(buttons) || buttons < 0 || buttons > 7) return null;
      if (now - last > DEADMAN_MS) pressed = 0;
      sequence = next;
      x = Math.abs(dx) > 0.12 ? dx : 0;
      y = Math.abs(dy) > 0.12 ? -dy : 0; // Cabinet up is positive; Phaser down is positive.
      pressed |= buttons & ~mask;
      mask = buttons;
      last = now;
      return null;
    },
    consume(now: number): CabinetState {
      if (now - last > DEADMAN_MS) {
        neutralize();
        return NEUTRAL;
      }
      const result = { x, y, pressed };
      pressed = 0;
      return result;
    },
  };
}

let receiver: ReturnType<typeof createCabinetReceiver> | undefined;
export const usingCabinet = () => receiver !== undefined;
export const readCabinet = () => receiver?.consume(performance.now()) ?? NEUTRAL;

export function installCabinet(): void {
  const origin = cabinetParent(location.search, document.referrer, window.parent !== window);
  if (!origin || receiver) return;
  const bridge = createCabinetReceiver();
  receiver = bridge;
  document.documentElement.dataset.cabinet = 'desktop';
  window.addEventListener('message', (event) => {
    if (event.origin !== origin || event.source !== window.parent || document.hidden) return;
    const response = bridge.receive(event.data, performance.now());
    if (response) window.parent.postMessage(response, origin);
  });
  window.addEventListener('blur', bridge.neutralize);
  window.addEventListener('pagehide', bridge.neutralize);
  document.addEventListener('visibilitychange', bridge.neutralize);
}


export function fitCabinetViewport(width: number, height: number) {
  const w = Math.max(1, Math.floor(Math.min(width, height * 16 / 9)));
  const h = Math.max(1, Math.round(w * 9 / 16));
  return { width: w, height: h, left: Math.floor((width - w) / 2), top: Math.floor((height - h) / 2) };
}
