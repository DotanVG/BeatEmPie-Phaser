# BeatEmPie: CI/CD

![CI/CD flow for BeatEmPie](ci-cd.svg)

> Snapshot: 2026-12-19. Inspected `staging` at `525b7388b9d3`. This page describes the observed process; it does not define new checks or deploy rules.

## What runs and where

### Trigger

- Pull request targeting staging/main, or push to either.

### CI · one Node job

- Ubuntu + Node 24: install, high-severity production audit,
- lint, typecheck, Node unit tests and Vite build.

### CD · Vercel

- staging → test site; main → live game and leaderboard API.
- Upstash Redis stores leaderboard data.

### Manual checks & publishing

- Gameplay and optional Playwright zoom check are outside CI.
- itch.io wrapper embeds live Vercel; Kamario is an embed host.

## Operational notes

`tests/*.test.mjs` includes targeting, dash, waves, menu, consent and leaderboard logic. See `docs/TESTING.md` for manual gameplay and optional Chromium. The actual dashboard settings and live leaderboard behavior were not tested by this audit. Repository configuration permits Vercel deployments only from main and staging.

Sources: tests/ · tools/check-zoom-entry.mjs · vercel.json · itch/

## Source of truth

- [`.github/workflows/ci.yml`](https://github.com/DotanVG/BeatEmPie-Phaser/blob/staging/.github/workflows/ci.yml)
- [`package.json`](https://github.com/DotanVG/BeatEmPie-Phaser/blob/staging/package.json)
- [`vercel.json`](https://github.com/DotanVG/BeatEmPie-Phaser/blob/staging/vercel.json)
- [GitHub Actions history](https://github.com/DotanVG/BeatEmPie-Phaser/actions)
