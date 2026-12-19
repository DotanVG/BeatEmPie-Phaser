import assert from 'node:assert/strict';
import { pathToFileURL, URL } from 'node:url';

const arg = process.argv[2];
const { chromium } = await import(arg && /^[A-Z]:[\\/]/i.test(arg) ? pathToFileURL(arg).href : arg ?? 'playwright');
const browser = await chromium.launch({ headless: true, executablePath: process.argv[3], args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const base = process.argv[4] ?? 'http://127.0.0.1:4213';
const errors = [];
const gameOrigin = 'https://beat-em-pie.vercel.app';
const stages = [
  { host: 'https://dotanv-git-staging-dotanvgs-projects.vercel.app', width: 844, height: 390 },
  { host: 'https://dotanv.vercel.app', width: 390, height: 844 },
  { host: 'https://dotanv.vercel.app', width: 1280, height: 800, desktop: true },
];
const nonce = '66533f3d-edd1-48a0-8bb7-2197f2454291';
try {
  for (const { host, width, height, desktop = false } of stages) {
    const context = await browser.newContext({ viewport: { width, height }, isMobile: !desktop, hasTouch: !desktop });
    await context.route('**/*', route => route.abort());
    await context.route(gameOrigin + '/**', async route => {
      const local = new URL(route.request().url());
      const response = await route.fetch({ url: new URL(local.pathname + local.search, base).href });
      await route.fulfill({ response });
    });
    await context.route(host + '/__cabinet_smoke', route => route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0}iframe{border:0;width:min(100vw, 512px);height:auto;aspect-ratio:16 / 9}</style><iframe id="game" width="390" height="219" sandbox="allow-scripts allow-same-origin" src="${gameOrigin}/?cabinet=1" referrerpolicy="strict-origin-when-cross-origin"></iframe><div><button id="a">A</button><button id="b">B</button><button id="c">C</button></div>`,
    }));
    const optionalRequests = [];
    context.on('request', r => {
      if (/\/(?:analytics|consent)[.]js$|gtag|google-analytics|\/_vercel\//.test(r.url())) optionalRequests.push(r.url());
    });
    await context.addInitScript(() => {
      if (globalThis.window.parent !== globalThis.window) globalThis.localStorage.setItem('dv-consent', JSON.stringify({ v: 1, analytics: 'granted' }));
    });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(host + '/__cabinet_smoke');
    await page.frameLocator('#game').locator('canvas').waitFor();
    const frame = page.frames().find(f => f.url().startsWith(gameOrigin));
    assert.ok(frame);
    await frame.waitForFunction(() => globalThis.game?.scene.isActive('GameScene') && Boolean(globalThis.game.scene.getScene('GameScene').player));
    assert.equal(await frame.evaluate(() => globalThis.game.scene.isActive('MainMenuScene')), false);
    assert.equal(await frame.locator('[data-dv-consent]').count(), 0);
    await page.evaluate(({ nonce, origin }) => {
      const content = globalThis.document.querySelector('iframe').contentWindow;
      const envelope = { type: 'dv-arcade', v: 1, nonce };
      let sequence = 0;
      globalThis.sendState = (x, y, buttons) => content.postMessage({ ...envelope, kind: 'input-state', sequence: sequence++, x, y, buttons }, origin);
      globalThis.ready = false;
      globalThis.window.addEventListener('message', e => {
        if (e.source === content && e.origin === origin && e.data?.kind === 'input-ready' && e.data.nonce === nonce) globalThis.ready = true;
      });
      content.postMessage({ ...envelope, kind: 'input-probe' }, origin);
      for (const [id, bit] of [['a', 1], ['b', 2], ['c', 4]]) {
        globalThis.document.getElementById(id).onclick = () => {
          globalThis.sendState(0, 0, bit);
          globalThis.setTimeout(() => globalThis.sendState(0, 0, 0), 80);
        };
      }
    }, { nonce, origin: gameOrigin });
    await page.waitForFunction(() => globalThis.ready === true);
    assert.equal(await frame.locator('html').getAttribute('data-cabinet'), 'desktop');
    const rect = await frame.locator('canvas').boundingBox();
    assert.ok(Math.abs(rect.width / rect.height - 16 / 9) < 0.02);
    assert.equal(await frame.locator('html').getAttribute('data-rotate-gate'), 'inactive');
    const start = await frame.evaluate(() => {
      const gs = globalThis.game.scene.getScene('GameScene');
      return { x: gs.player.x, y: gs.player.y, noTouchOverlay: !gs.touch, dropped: gs.piesDropped };
    });
    assert.ok(start.noTouchOverlay && start.dropped === 0);
    await page.evaluate(() => {
      globalThis.sendState(1, 0.5, 0);
      const timer = globalThis.setInterval(() => globalThis.sendState(1, 0.5, 0), 100);
      globalThis.setTimeout(() => globalThis.clearInterval(timer), 650); // Deliberately no release (test the deadman).
    });
    await frame.waitForFunction(({ x, y }) => {
      const p = globalThis.game.scene.getScene('GameScene').player;
      return p.x > x + 25 && p.y < y - 10;
    }, start);
    await frame.waitForFunction(() => {
      const p = globalThis.game.scene.getScene('GameScene').player;
      return p.moveX === 0 && p.moveY === 0;
    });
    await page.locator('#a')[desktop ? 'click' : 'tap']();
    await frame.waitForFunction(() => globalThis.game.scene.getScene('GameScene').piesDropped === 1);
    await page.locator('#b')[desktop ? 'click' : 'tap']();
    await frame.waitForFunction(() => globalThis.game.scene.getScene('GameScene').player.isDashing);
    const previousPie = await frame.evaluate(() => globalThis.game.scene.getScene('GameScene').pies.selectedIndex);
    await page.locator('#c')[desktop ? 'click' : 'tap']();
    await frame.waitForFunction(previous => globalThis.game.scene.getScene('GameScene').pies.selectedIndex !== previous, previousPie);
    assert.deepEqual(optionalRequests, []);
    assert.equal(await frame.evaluate(() => JSON.parse(globalThis.localStorage.getItem('dv-consent')).analytics), 'granted');
    console.log(`PASS ${width}x${height}: direct start, tracking off with prior consent unchanged, diagonal movement, deadman, pie, dash`);
    await context.close();
  }
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base + '/?cabinet=1');
  await page.waitForFunction(() => globalThis.game?.scene.isActive('RotateScene'));
  assert.equal(await page.locator('html').getAttribute('data-cabinet'), null);
  assert.deepEqual(errors, []);
  console.log('PASS standalone mobile portrait still shows rotate gate even with cabinet query');
} finally {
  await browser.close();
}
