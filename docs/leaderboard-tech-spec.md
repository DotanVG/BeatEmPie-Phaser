# BeatEmPie leaderboard — technical spec v1

One public board for the only campaign. No accounts. The game stays playable when this API is down.

## Choice

Vercel Functions (Node, `fra1`) plus Upstash Redis from the Vercel Marketplace free tier. Sorted sets give the top 50 without a second database. Render free tier sleeps, Supabase free pauses, and MongoDB needs more code for the same board. A later swap to Neon or Mongo is possible because the HTTP API below is the contract, not the Redis key layout.

`vercel.json` sets `"regions": ["fra1"]` and leaves the existing headers and git deploy flags as they are. Functions run next to the database. Static files stay on the CDN.

Runtime names, already set for Production and Preview: `KV_REST_API_URL`, `KV_REST_API_TOKEN`, `KV_REST_API_READ_ONLY_TOKEN`, `KV_URL`, `REDIS_URL`. The server uses `@upstash/redis` `Redis.fromEnv()`, which reads `KV_REST_API_URL` and `KV_REST_API_TOKEN`. The signing key is `HMAC-SHA256(key = KV_REST_API_TOKEN, message = "beatempie-leaderboard-v1")`. No new env var. Values are never logged, returned, or committed.

Preview and Production share that one Upstash store. Every Redis key (boards, run tokens, and rate-limit keys) is prefixed from `VERCEL_ENV`, which Vercel sets per deployment: `prod:` when `VERCEL_ENV === 'production'`, and `preview:` for preview, development, and local runs where the variable is absent. A QA submit on a preview deploy cannot appear on the live board. Manual removal has to use the prefixed key.

## API

Same-origin only. No CORS headers and no cookies. Route files live in `api/`. Shared helpers live in `api/_lib/` so Vercel does not deploy them as extra functions. Source imports use a `.ts` extension; `rewriteRelativeImportExtensions` rewrites those to `.js` in the emitted functions.

| Method | Path | Role |
| --- | --- | --- |
| POST | `/api/run/start` | Issue a one-time run token. |
| POST | `/api/leaderboard/submit` | Accept or reject one finished run. |
| GET | `/api/leaderboard?range=all\|week` | Top 50. `Cache-Control: public, s-maxage=10, max-age=10`. |

Submit body: `token`, `nickname`, `score`, `victory`, `version`. Elapsed is not accepted from the client. A client field named `elapsed` is ignored.

Success: `{ "ok": true, "listed": true }`. `listed` is false when the score was valid but did not stay in either top 50.

Errors: `{ "error": "<code>" }` with 400 (body, nickname, length, chars, score, elapsed, victory, rate, version, range), 401 (`token`), 409 (`used`), 429 (`rate`, `Retry-After: 60`), 503 (`unavailable`).

## Run token

`runId.issuedAt.hmac` where `hmac` is HMAC-SHA256 over `runId.issuedAt` using the derived key. `runId` is a UUID. `issuedAt` is server `Date.now()` at start.

`<prefix>run:<runId>` stores `v1:<issuedAt>` with a 2 hour TTL. The prefix is `prod:` or `preview:` (see above). Submit checks the signature, then the limits, then `GETDEL`. A second submit, a missing key, or a mismatched value is rejected. A bad nickname or a failed score check does not delete the key, so the player can fix the name. A run older than 2 hours is deleted and rejected. Fights longer than 2 hours cannot be saved.

## Score limits

Unchanged in the game. Boss summons still award points. The server rejects:

- score above 70,000, below 0, or not an integer
- server elapsed under 14 seconds
- victory and server elapsed under 65 seconds
- score / elapsed above 2,000 points per second (exactly 2,000 is allowed)

Elapsed is server time from token issue to submit. These limits block absurd scores. They do not stop a careful cheater (a 60,000 score at 70 seconds passes). v2, if cheating shows up, would replay a run log and compute the score on the server.

## Boards

Each accepted submit is its own entry. Redis sorted sets, under the same `prod:` or `preview:` prefix as the run token:

- `<prefix>lb:all` — no TTL, trimmed to 50 highest
- `<prefix>lb:week:<ISO week>` — for example `preview:lb:week:2026-W01`, TTL 15 days from the latest submit, trimmed to 50

The member is JSON: nickname, score, victory, `elapsedMs`, game version, server timestamp, plus a random `id` so two equal rows do not collapse. The id is not returned. Nothing else is stored. No mode field: there is one campaign.

## Rate limit and IP

Fixed 60 second windows, `INCR` plus `EXPIRE` on the first hit. These keys use the same prefix as the boards:

- `<prefix>rl:start:<ip hash>` — 10 starts per minute
- `<prefix>rl:submit:<ip hash>` — 5 submits per minute
- `<prefix>rl:submit:run:<runId>` — 5 submit attempts per minute for that token

The IP is read from `x-real-ip` or the first `x-forwarded-for` hop, then HMAC-hashed with the signing key. Only the hash is used, as a key that expires in about a minute. The address is not written to the board and is not kept.

## Nicknames

3–16 characters after trim. English letters, Hebrew letters (א–ת), digits, space, `_`, `-`. A small English and Hebrew blocklist uses a lowercased contains check on the name with spaces, `_` and `-` removed. The client stores the last accepted name in `beatempie.nickname.v1`, next to `beatempie.save.v1`. The save record itself is unchanged.

Removal is manual: delete the sorted-set member in Upstash. There is no admin route.

## Client

`GameScene.create` calls `POST /api/run/start` and continues either way. After `CombatSystem.finalize()` in `endGame`, the final score and victory flag are remembered. Victory and game over show a nickname field, Save, and Board. The main menu opens the same board. All-time and this week are tabs. The row that matches the saved nickname and its best listed score is marked `you`. "Your best" is the on-device high score.

Requests use `/api/...` on the page origin. The itch.io page loads `https://beat-em-pie.vercel.app/`, so the iframe is same-origin with the API. A failed start, a 503, or a network error shows "Leaderboard is offline. Your score stays on this device." Menus and play are not blocked. After a save, the board is refetched with a cache-busting query so the 10 second CDN cache does not hide the new row.

`npm run dev` does not serve `/api`. The board reports offline locally; production on Vercel serves the functions.

## Privacy

Stored on a row: nickname, score, victory, server elapsed, game version, timestamp. The nickname is public on the board. IP hashes exist only as short-lived rate-limit keys. No account, email, or cookie is added here. The separate consent work is not required for this board.

## Checks

`npm test` covers the cap, elapsed, victory floor, points per second, nickname filter, token sign/verify/reuse, rate limits, and the top-50 week key against an in-memory store. The existing test script is `node --test`. Vitest is not installed, and a second runner was not added.
