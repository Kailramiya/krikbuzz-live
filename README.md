# Krikbuzz Live

[Watch India v Australia](https://krikbuzz-live-app.aman-matchday.workers.dev/) · [Health check](https://krikbuzz-live-app.aman-matchday.workers.dev/api/health) · [Match snapshot](https://krikbuzz-live-app.aman-matchday.workers.dev/api/matches/demo)

A simulated five-over cricket match with live commentary, predictions, chat, a leaderboard and grounded questions. No login is needed to watch, replay deliveries or ask questions. Create a fan account to predict or chat.

![Krikbuzz Live on desktop](docs/desktop.png)

[Phone screenshot](docs/mobile.png) · [Benchmark report](docs/benchmark.json)

## Verified deployment

On 27 December 2026 the public endpoint was tested from a single load generator with 50 clients for 60 seconds. Ten clients disconnected for eight seconds, then resumed from their last delivery. Across sequences 261–285, all 1,250 expected copies arrived, including 40 replays. The test detected zero gaps, duplicates or unexpected disconnects. Estimated live arrival latency was 109.5 ms median, 122.5 ms at p95 and 333.5 ms maximum. The largest simulator gap was 2,503 ms.

These observations are specific to that run. The harness calibrates server time with the fastest of five round trips and excludes replay from live latency. It checks client sequences against stored HTTP history. Deployment version was `34ec2164-8bde-4882-8fdb-076c34cafd15`.

## Run locally

Use Node.js 24 and npm. The default development environment stores SQLite data under the ignored `.wrangler` directory. It uses local factual commentary, a basic profanity filter and deterministic question matching so it works without a provider account. Production uses Cloudflare Workers AI.

```sh
npm ci
cp .dev.vars.example .dev.vars
npm run dev
```

Open http://localhost:8787. For frontend hot reload, also run `npx vite` and use its URL. To test admin features, set `ADMIN_EMAIL` and a strong random `ADMIN_PASSWORD` in the private `.dev.vars` before starting. The first admin login provisions the account. Public signup always creates fans. The admin password is hashed on first use, so changing an environment variable alone won't rotate an existing admin password.

## Test

```sh
npm run typecheck
npm test
npm run build

# With the local server running
npm run test:contract
npm run test:settlement
npm run test:browser
npm run test:load -- --clients 50 --duration 60
```

- The unit suite covers seeded replays, legal balls, strike, extras, wickets, chases, ties, buckets, AI validation, refusals and highlights.
- The contract test creates a temporary fan account and writes predictions and chat to the chosen environment. Use `node --env-file=.dev.vars tests/contract.mjs` to include the admin path. The settlement test only runs on localhost and advances the match using the admin login.
- The browser test uses installed Chrome through Playwright and axe-core. It checks six viewport widths, keyboard interaction, offline reload and reconnect. It exercises signup, chat and a simulated speech transcript on localhost. Real speech recognition requires microphone permission and a compatible browser.
- Run the public benchmark with `BASE_URL=https://krikbuzz-live-app.aman-matchday.workers.dev npm run test:load -- --clients 50 --duration 60`. Keep the service deployed throughout the measurement. The public browser check uses the same variable and skips account creation.

## Deploy

Use your own unique production Worker name in `wrangler.jsonc` if deploying a fork. Sign in with `npx wrangler login`, then run `npm run deploy`. Set the admin secrets using `npx wrangler secret put ADMIN_EMAIL --env production` and `npx wrangler secret put ADMIN_PASSWORD --env production`. Keep production values out of source control. Open the match once to initialize its first alarm. Subsequent deliveries continue without any browsers connected.

Cloudflare serves the Vite build and routes `/api/*` and `/ws` to the Worker. Production requires SQLite Durable Objects and an AI binding. There is no separate database, Redis service or browser-visible AI key.

## HTTP and socket contract

JSON request bodies use `Content-Type: application/json`. Send the returned token as `Authorization: Bearer <token>`. Sessions expire after 24 hours. The browser stores the token in session storage. SQLite stores a token digest and bcrypt password hashes.

| Method | Path | Request or response |
|---|---|---|
| GET | `/api/health` | `{"status":"ok"}` |
| POST | `/api/auth/signup` | `{email,password,name}` → `{token,user}` |
| POST | `/api/auth/login` | `{email,password}` → `{token,user}` |
| GET / POST | `/api/auth/me`, `/api/auth/logout` | Restore or revoke a session |
| GET | `/api/matches` | `{matches}` with the live match and next eligible prediction |
| GET | `/api/matches/demo` | Current game, sequence, cycle, balls, latest summary and prediction target |
| GET | `/api/matches/demo/balls?since=42` | `{balls}` with every stored delivery strictly after 42 in ascending order |
| POST | `/api/matches/demo/predictions` | `{innings,over,bucket}` for a signed-in fan. Optional cycle guards stale requests |
| GET | `/api/matches/demo/predictions/me` | Current fan's saved choices and awarded points |
| GET | `/api/matches/demo/leaderboard` | `{leaderboard}` for this match cycle |
| GET / POST | `/api/matches/demo/chat` | Last 60 messages or authenticated `{text}` submission |
| POST | `/api/matches/demo/ask` | `{question}` → `{answer,asOf}` |
| POST | `/api/matches/demo/simulate` | Admin only. Advances one delivery |

Errors carry an `error` field. Invalid data returns 400, missing sessions 401, unauthorized roles 403, unknown matches 404, duplicate or locked predictions 409, abusive chat 422 and throttled requests 429. A moderation outage returns 503 without publishing the message. The chat limit is five attempts in a sliding ten-second window per user.

Connect to `wss://krikbuzz-live-app.aman-matchday.workers.dev/ws?matchId=demo&since=42`. Each delivery is a JSON event with type `ball`, an integer `seq`, one-based innings and over, player names, runs, extras, legality, commentary, resulting score and the simulator's millisecond timestamp. Only ball messages advance the cursor. A `commentary` patch references `ballSeq`. Other events include `chat`, `leaderboard`, `prediction_result`, `innings_end`, `summary`, `match_end`, `match_start` and `sync_complete`.

## Walkthrough

**How does replay avoid losing the next live ball?** One Durable Object owns the demo and its monotonically increasing sequence across cycles. It commits a delivery and any prediction settlement in one synchronous SQLite transaction before broadcasting. The socket upgrade, ordered SQL replay and final sync event run without an await between them, so the next simulator alarm cannot interleave with replay. New visitors load the current snapshot first. A reconnect sends the last applied sequence. The client ignores duplicate deliveries and reconnects on a gap. HTTP history streams in batches against a fixed upper sequence.

**How does the game work?** The alarm targets a 2.5-second cadence. Each side gets 30 legal balls. Wides and no-balls add an extra without consuming a legal ball. The simulator models bowled wickets, free hits, strike rotation, all-outs, ties and early chases. A new cycle swaps the team batting first. This is a synthetic match with a simplified dismissal model.

**How do predictions lock?** The next eligible over is exposed in `nextPrediction`. Its first delivery locks it, including an illegal delivery. Server validation and insertion run in one synchronous turn. The unique key includes fan, cycle, innings and over. Buckets `0-5`, `6-10` and `11+` earn 10 points for an exact hit, 3 for an adjacent bucket and 0 otherwise. Started partial overs settle on innings end. Unplayed predictions are void. Rankings use points, exact hits and earliest entry.

**How are invented statistics prevented?** The Granite model classifies questions into a bounded set of intents. TypeScript resolves players, ties and statistics from a single stored game snapshot. Unsupported questions get a refusal. The model cannot execute SQL or provide final numbers. Commentary uses outcome-specific, validated AI phrases with actual player names and figures. The live score never waits for AI. Cached phrases cover repeated events, and an optional fresh call updates commentary while fans are watching, capped at 4,000 calls per UTC day. A factual line covers cache warm-up and outages. AI orders three computed highlights after each innings.

**What breaks first at 100,000 fans?** The single object's broadcast loop, queued bytes and socket capacity become bottlenecks. Keep a single scorer and a durable delivery log. Partition spectators across gateway instances with a shared event stream and replay cursors. Isolate moderation and chat throughput, aggregate leaderboards and load-test reconnect bursts. The present deployment uses one coordinator. There is no Redis cluster or wicket push service.

**Operational limits.** Check Workers logs and the Cloudflare dashboard for alarm delays, AI failures, SQLite storage, row usage and request quotas. The daily simulator volume is about 34,560 deliveries. History grows continuously. The demo has no automatic deletion, so long-term operation requires archiving history or expanding storage. Very old socket cursors require proportional replay work. In-memory throttle windows reset when the object restarts. Offline mode caches the public shell and last scorecard only. Live actions require connectivity. Speech recognition depends on the device and may use its browser's speech service.
