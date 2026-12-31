import Phaser from 'phaser';
import { inject } from '@vercel/analytics';
import { injectSpeedInsights } from '@vercel/speed-insights';
import { gameConfig } from './config';
import { installFullscreenButton } from './fullscreen';
import { installOrientationGate } from './orientation';
import { fitCabinetViewport, installCabinet, usingCabinet } from './cabinetInput';

// Decide which entry path applies before any optional script can read old consent.
installCabinet();
if (!usingCabinet()) {
  const analyticsConfig = document.createElement('script');
  analyticsConfig.src = '/analytics.js';
  const loadConsent = () => {
    const consent = document.createElement('script');
    consent.src = '/consent.js';
    consent.addEventListener('load', setupVercelAnalytics, { once: true });
    document.head.appendChild(consent);
  };
  analyticsConfig.addEventListener('load', loadConsent, { once: true });
  analyticsConfig.addEventListener('error', loadConsent, { once: true });
  document.head.appendChild(analyticsConfig);
}

function setupVercelAnalytics(): void {
  if (location.hostname !== 'beat-em-pie.vercel.app') return;
  type Consent = {
    get(): 'granted' | 'denied' | null;
    onChange(listener: () => void): void;
  };
  const consent = (globalThis as { dvConsent?: Consent }).dvConsent;
  if (!consent) return;

  let started = false;
  const startIfGranted = () => {
    if (started || consent.get() !== 'granted') return;
    started = true;
    // Loaded scripts persist, so check for withdrawal on every event.
    const beforeSend = <T extends { url: string }>(event: T): T | null =>
      consent.get() === 'granted' ? { ...event, url: location.origin + location.pathname } : null;
    inject({ beforeSend });
    injectSpeedInsights({ beforeSend });
  };
  consent.onChange(startIfGranted);
  startIfGranted();
}

/**
 * Entry point. Boots the Phaser game (the HTML pre-loader is removed in BootScene).
 * Deferred to its own task so evaluating the bundle and booting Phaser (renderer init)
 * aren't one long main-thread block on mobile; the HTML loader stays painted meanwhile.
 */
setTimeout(() => {
  const game = new Phaser.Game(gameConfig);
  game.scale.updateBounds();
  game.scale.refresh();

  // Landscape-only gate: pause gameplay + audio while a phone is held in portrait.
  installOrientationGate(game, usingCabinet() ? fitCabinetViewport : undefined);
  if (!usingCabinet()) installFullscreenButton(game);

  // Expose the instance for debugging during development only.
  if (import.meta.env.DEV) {
    (window as unknown as { game: Phaser.Game }).game = game;
  }
});
