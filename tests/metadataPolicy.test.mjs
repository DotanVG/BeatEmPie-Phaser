import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { URL } from 'node:url';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));

test('VideoGame JSON-LD agrees with page metadata and published game facts', () => {
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  assert.equal(blocks.length, 1);
  const game = JSON.parse(blocks[0][1]);
  assert.equal(game['@context'], 'https://schema.org');
  assert.deepEqual(game['@type'], ['VideoGame', 'WebApplication']);
  assert.equal(game.name, 'BeatEmPie');
  assert.equal(game.description, html.match(/name="description"\s+content="([^"]+)"/)[1]);
  assert.equal(game.url, html.match(/rel="canonical" href="([^"]+)"/)[1]);
  assert.equal(game.image, html.match(/property="og:image" content="([^"]+)"/)[1]);
  assert.equal(game.screenshot, 'https://beat-em-pie.vercel.app/landing-gameplay.webp');
  assert.ok(existsSync(new URL('../public/landing-gameplay.webp', import.meta.url)));
  assert.deepEqual(game.author, {
    '@type': 'Person',
    name: 'Dotan Veretzky',
    description: 'Software engineer, game developer, web and AI developer',
    url: 'https://dotanv.vercel.app',
    sameAs: [
      'https://www.linkedin.com/in/dotan-v/',
      'https://github.com/DotanVG',
    ],
  });
  assert.equal(game.gamePlatform, 'Web browser');
  assert.equal(game.applicationCategory, 'GameApplication');
  assert.equal(game.operatingSystem, 'Any');
  assert.equal(game.browserRequirements, 'Requires JavaScript and HTML5 canvas');
  assert.ok(!('aggregateRating' in game) && !('review' in game) && !('rating' in game));
  for (const url of [game.url, game.image, game.author.url, game.sameAs, game.offers.availability]) {
    assert.equal(new URL(url).protocol, 'https:');
  }
  assert.deepEqual(game.genre, ['Arcade', "Beat 'em up"]);
  assert.deepEqual(game.offers, {
    '@type': 'Offer', price: 0, priceCurrency: 'USD', availability: 'https://schema.org/InStock',
  });
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  assert.equal(game.sameAs, 'https://dotanv.itch.io/beatempie');
  assert.ok(readme.includes(game.sameAs));
});

test('social metadata and discovery files consistently describe the production game', () => {
  const production = 'https://beat-em-pie.vercel.app/';
  const title = html.match(/<title>([^<]+)<\/title>/)[1];
  const description = html.match(/name="description"\s+content="([^"]+)"/)[1];
  for (const prefix of ['og', 'twitter']) {
    for (const [field, expected] of [['title', title], ['description', description], ['image', `${production}og-image.jpg`]]) {
      const tag = html.match(new RegExp(`<meta\\s+(?:property|name)="${prefix}:${field}"\\s+content="([^"]+)"`));
      assert.equal(tag?.[1], expected, `${prefix}:${field}`);
    }
    assert.match(html, new RegExp(`(?:property|name)="${prefix}:image:alt"\\s+content="[^"]+"`));
  }
  assert.match(html, /name="twitter:card" content="summary_large_image"/);
  assert.equal(html.match(/property="og:url" content="([^"]+)"/)[1], production);
  assert.equal(html.match(/rel="canonical" href="([^"]+)"/)[1], production);
  const robots = readFileSync(new URL('../public/robots.txt', import.meta.url), 'utf8');
  assert.match(robots, /User-agent: \*\s+Allow: \//);
  assert.ok(robots.includes(`Sitemap: ${production}sitemap.xml`));
  const sitemap = readFileSync(new URL('../public/sitemap.xml', import.meta.url), 'utf8');
  assert.match(sitemap, /xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9"/);
  assert.deepEqual([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]), [production]);
});

test('CSP preserves existing iframe ancestors and allows itch web and desktop embeds', () => {
  const headers = config.headers.flatMap(rule => rule.headers);
  assert.ok(headers.some(header => header.key.toLowerCase() === 'content-security-policy'));
  const policies = headers.filter(header =>
    ['content-security-policy', 'content-security-policy-report-only'].includes(header.key.toLowerCase()),
  );
  for (const policy of policies) {
    const ancestors = policy.value.split(';').map(directive => directive.trim().split(/\s+/))
      .find(([name]) => name === 'frame-ancestors');
    if (policy.key.toLowerCase() === 'content-security-policy-report-only' && !ancestors) continue;
    assert.ok(ancestors, policy.key);
    for (const wide of ['*', 'https:', 'http:', 'data:']) assert.ok(!ancestors.includes(wide), policy.key + ': ' + wide);
    for (const source of [
    'https://dotanv.vercel.app',
    'https://dotanv-git-staging-dotanvgs-projects.vercel.app',
    'https://dotanv-git-shraga-man-cave-3d-dotanvgs-projects.vercel.app',
    'https://dotanv-git-codex-arcade-embed-all-dotanvgs-projects.vercel.app',
      "'self'", 'https://*.itch.io', 'https://itch.io', 'https://html-classic.itch.zone',
      'https://html.itch.zone', 'https://*.itch.zone', 'https://*.hwcdn.net', 'itch-cave:', 'https://kamario.games', 'https://*.kamario.games',
    ]) {
      assert.ok(ancestors.includes(source), `${policy.key}: ${source}`);
    }
  }
});

test('hosting policy denies unused powerful APIs without restricting game features', () => {
  const headers = config.headers.find(rule => rule.source === '/(.*)').headers;
  const policy = headers.find(header => header.key === 'Permissions-Policy').value;
  const directives = Object.fromEntries(policy.split(',').map(directive =>
    directive.trim().split('='),
  ));
  for (const feature of ['camera', 'microphone', 'geolocation', 'payment', 'usb', 'serial', 'hid', 'midi', 'display-capture', 'xr-spatial-tracking']) {
    assert.equal(directives[feature], '()', feature);
  }
  for (const feature of ['fullscreen', 'gamepad', 'autoplay']) {
    assert.ok(!(feature in directives), feature);
  }
  for (const header of headers) {
    assert.ok(!['X-Frame-Options', 'Cross-Origin-Opener-Policy', 'Cross-Origin-Embedder-Policy', 'Cross-Origin-Resource-Policy'].includes(header.key));
  }
  assert.ok(!html.includes('http-equiv="Permissions-Policy"'));
});
