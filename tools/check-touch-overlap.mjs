// DOT-177: at phone sizes nothing on the page may sit on top of a control.
// Starts its own dev server. Needs a separately installed Playwright (see docs/TESTING.md).
// Usage: node tools/check-touch-overlap.mjs [playwright module] [--channel chrome] [--out folder]
/* global window, document, getComputedStyle */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { createServer } from 'vite';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { channel: { type: 'string' }, out: { type: 'string' } },
});
const { chromium } = await import(positionals[0] ?? 'playwright');
if (values.out) await mkdir(values.out, { recursive: true });

const phones = [[568, 320], [640, 304], [640, 360], [667, 375], [740, 360], [800, 304], [844, 390], [915, 412], [1024, 768]];
// iPhone browsers have no fullscreen for pages, so the button is absent there.
const runs = [...phones.map((size) => ({ size, fullscreen: true })), { size: [844, 390], fullscreen: false }];
const board = Array.from({ length: 12 }, (_, i) => ({
  rank: i + 1, nickname: `player${i}`, score: 9000 - i, victory: i < 3, elapsedMs: 1, version: '1', at: 1,
}));

/** Runs in the page: how much of every control is under some other element. */
function covered() {
  const canvas = document.querySelector('#game-root canvas');
  const frame = canvas.getBoundingClientRect();
  const sx = frame.width / 1920, sy = frame.height / 1080;
  const controls = [];
  const canvasBox = (name, b, round) => controls.push({
    name, round, own: canvas,
    left: frame.left + b.x * sx, top: frame.top + b.y * sy, width: b.width * sx, height: b.height * sy,
  });
  for (const scene of window.game.scene.getScenes(true)) {
    const visit = (object, parents) => {
      if (!object.visible) return;
      const chain = [...parents, object];
      object.list?.forEach((child) => visit(child, chain));
      if (!object.input?.enabled) return;
      const b = object.getBounds();
      if (b.width > 1800) return; // full-screen dimmers
      const label = chain.flatMap((o) => o.list ?? []).find((o) => o.text)?.text ?? object.text ?? object.type;
      canvasBox(`${scene.scene.key} ${label.trim()} @${Math.round(b.centerX)},${Math.round(b.centerY)}`, b, object.type === 'Arc');
    };
    scene.children.list.forEach((object) => visit(object, []));
    if (scene.touch) canvasBox('GameScene joystick', scene.touch.base.getBounds(), true);
  }
  // An open leaderboard covers the menu on purpose: then only its own controls count.
  const modal = document.querySelector('#lb-board');
  if (modal) controls.length = 0;
  for (const own of (modal ?? document).querySelectorAll('button, input, a[href]')) {
    const style = getComputedStyle(own);
    if (own.closest('.visually-hidden') || style.visibility === 'hidden') continue;
    // A link that wraps has one box per line.
    for (const { left, top, width, height } of own.getClientRects()) if (width) {
      const radius = parseFloat(style.borderTopLeftRadius) * (style.borderTopLeftRadius.endsWith('%') ? width / 100 : 1);
      controls.push({ name: own.id || own.textContent.trim() || own.name, own, left, top, width, height,
        radius: Math.min(radius, width / 2, height / 2) });
    }
  }
  const steps = 24;
  return controls.map(({ name, own, round, radius = 0, left, top, width, height }) => {
    let points = 0, hidden = 0;
    const by = new Set();
    for (let i = 0; i <= steps; i++) for (let j = 0; j <= steps; j++) {
      const u = (i / steps) * 1.96 - 0.98, v = (j / steps) * 1.96 - 0.98;
      if (round && u * u + v * v > 0.95) continue;
      // The corner outside a rounded edge is not part of the button.
      const cx = Math.max(0, (Math.abs(u) * width) / 2 - width / 2 + radius), cy = Math.max(0, (Math.abs(v) * height) / 2 - height / 2 + radius);
      if (radius && Math.hypot(cx, cy) > radius - 1) continue;
      const x = left + ((u + 1) / 2) * width, y = top + ((v + 1) / 2) * height;
      const hit = document.elementFromPoint(x, y);
      if (!hit) continue; // scrolled or bobbing off screen
      points++;
      if (hit !== own && !own.contains(hit)) { hidden++; by.add(hit.id || hit.className || hit.tagName); }
    }
    return { name, percent: points ? Math.round((100 * hidden) / points) : 0, by: [...by].join(', ') };
  });
}

const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
await server.listen();
const url = server.resolvedUrls.local[0];
const browser = await chromium.launch({ headless: true, channel: values.channel,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio'] });
const failures = [];
try {
  for (const { size: [width, height], fullscreen } of runs) {
    const tag = `${width}x${height}${fullscreen ? '' : '-no-fullscreen'}`;
    const context = await browser.newContext({ viewport: { width, height }, screen: { width, height }, isMobile: true, hasTouch: true });
    await context.route('**/*', (route) => {
      const target = new globalThis.URL(route.request().url());
      if (target.hostname !== '127.0.0.1') return route.abort();
      if (target.pathname === '/api/leaderboard') return route.fulfill({ json: { entries: board } });
      return target.pathname.startsWith('/api/') ? route.fulfill({ status: 503, json: {} }) : route.continue();
    });
    if (!fullscreen) await context.addInitScript(() => {
      for (const key of ['fullscreenEnabled', 'webkitFullscreenEnabled']) {
        Object.defineProperty(document, key, { get: () => false });
      }
    });
    const page = await context.newPage();
    page.on('pageerror', (error) => failures.push(`${tag} page error: ${error.message}`));
    const active = (key) => page.waitForFunction((name) => window.game?.scene.isActive(name), key, { timeout: 60_000 });
    const check = async (state) => {
      const rows = await page.evaluate(covered);
      assert.ok(rows.length > 1, `${tag} ${state}: no controls found`);
      const bad = rows.filter((row) => row.percent > 0);
      console.log(`${tag} ${state}: ${rows.length} controls, ${bad.length ? bad.map((r) => `${r.name} ${r.percent}% under ${r.by}`).join(' | ') : 'all clear'}`);
      // The small "Cookies" pill may touch the rim of the joystick on the shortest screens.
      failures.push(...bad.filter((r) => !(r.name === 'GameScene joystick' && r.percent <= 5))
        .map((r) => `${tag} ${state}: ${r.name} is ${r.percent}% under ${r.by}`));
      if (values.out) await page.screenshot({ path: `${values.out}/${tag}-${state}.png` });
    };

    await page.goto(url);
    await active('MainMenuScene');
    await page.locator('.dvc-bar').waitFor();
    await page.waitForTimeout(800); // buttons pop in
    await check('menu-first-visit');
    await page.touchscreen.tap((960 / 1920) * width, (940 / 1080) * height);
    await page.locator('#lb-board li').first().waitFor();
    await check('leaderboard');
    await page.locator('#lb-board header button').tap();
    await page.locator('#lb-board').waitFor({ state: 'detached' });
    await page.touchscreen.tap((960 / 1920) * width, (540 / 1080) * height);
    await active('GameScene');
    await page.waitForTimeout(500);
    await check('playing');
    // The end card needs a score; skip the fight itself.
    await page.evaluate(() => {
      const scene = window.game.scene.getScene('GameScene');
      scene.combat.addScore(500);
      scene.endGame(false);
    });
    await active('GameOverScene');
    await page.locator('#lb-save-card, #lb-save-open').filter({ visible: true }).first().waitFor();
    await page.waitForTimeout(1500);
    await check('game-over');
    await context.close();
  }
} finally {
  await browser.close();
  await server.close();
}
assert.deepEqual(failures, []);
