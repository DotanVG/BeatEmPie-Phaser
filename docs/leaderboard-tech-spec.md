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

Success: `{ "ok": true }`. Rank and listing are fetched after acknowledgement, so board reads never delay a submit. The request and error JSON are unchanged. An optional `nickname` query on the all-time board adds `best: number | null` for a post-ack personal-best lookup, including names outside the top 50. Ordinary board responses are unchanged.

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

Each normalized nickname has one current best in each Redis sorted set, under the same `prod:` or `preview:` prefix as the run token:

- `<prefix>lb:all:best` — no TTL
- `<prefix>lb:week:<ISO week>:best` — for example `preview:lb:week:2026-W01:best`, TTL 15 days from the latest submit

The stable member is `n:<trimmed NFKC lowercase nickname>`. A single `ZADD GT` per board keeps the best score without a read-modify-write. Score-addressed metadata lives in `<board>:entries`, a Redis hash keyed by member and score, and preserves nickname spelling, victory, `elapsedMs`, game version, timestamp and internal id. Its weekly TTL refreshes together with the weekly index. Metadata is written before the index; lower/concurrent submissions cannot replace higher-score metadata. Index members are retained outside the top 50 so an unlisted personal best is also preserved. The response still contains only the top 50.

Existing JSON members in `lb:all` / `lb:week:<ISO week>` remain readable without an administrative rewrite. The reader combines up to 50 legacy rows with up to 50 current bests, then deduplicates by normalized nickname and highest score. Separate indexes keep every legacy personal best available for the optional nickname lookup even if it falls outside the current top 50. No legacy row is deleted, and the legacy weekly TTL still refreshes on submit. Metadata contains a record per submitted nickname/score pair; growth may warrant compaction if leaderboard usage grows.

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

`GameScene.create` calls `POST /api/run/start` and continues either way. After `CombatSystem.finalize()` in `endGame`, the final score and victory flag are remembered. Positive-score results show a pie-style nickname card with Save and Not now. Short screens offer a Save score button first, then a compact card clear of navigation. Validation stays inside the card; a valid Save closes it synchronously and shows a 28px corner spinner while the request runs. Result scenes remain visible in portrait; gameplay keeps its rotation prompt and pause behavior. Save requests outlive scene navigation and retain their own run snapshot.

Acknowledgement shows a three-second corner toast. Fresh board reads refine it to rank, unchanged personal best or not in the top 50; a failed follow-up read leaves the confirmed generic saved message. Tapping the toast opens the existing board, and errors have a one-tap Retry. Offline scores are stored in `beatempie.pending-scores.v1` and each gets one automatic attempt on a subsequent board open. A run whose start token could not be obtained remains local; a new token is never minted at save time. The main menu opens the same board. All-time and this week are tabs. The row that matches the saved nickname and its best listed score is marked `you`. "Your best" is the on-device high score.

Requests use `/api/...` on the page origin. The itch.io page loads `https://beat-em-pie.vercel.app/`, so the iframe is same-origin with the API. A failed start, a 503, or a network error shows "Leaderboard is offline. Your score stays on this device." Menus and play are not blocked. After a save, the board is refetched with a cache-busting query so the 10 second CDN cache does not hide the new row. English remains active because the game has no language setting or Hebrew UI; the agreed English/Hebrew save strings live together in `copy.ts`.

`npm run dev` does not serve `/api`. The board reports offline locally; production on Vercel serves the functions.

## Privacy

Stored on a row: nickname, score, victory, server elapsed, game version, timestamp. The nickname is public on the board. IP hashes exist only as short-lived rate-limit keys. No account, email, or cookie is added here. The separate consent work is not required for this board.

## Checks

`npm test` covers the cap, elapsed, victory floor, points per second, nickname filter, token sign/verify/reuse, rate limits, and the top-50 week key against an in-memory store. The existing test script is `node --test`. Vitest is not installed, and a second runner was not added.
