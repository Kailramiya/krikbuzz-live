# Krikbuzz Live

[Watch India v Australia](https://krikbuzz-live-app.aman-matchday.workers.dev/) · [Health check](https://krikbuzz-live-app.aman-matchday.workers.dev/api/health) · [Match snapshot](https://krikbuzz-live-app.aman-matchday.workers.dev/api/matches/demo)

A simulated five-over cricket match with live commentary, predictions, chat, a leaderboard and grounded questions. No login is needed to watch, replay deliveries or ask questions. Create a fan account to predict, chat, react or subscribe to wicket notifications.

[Three-minute demo and technical walkthrough](docs/WALKTHROUGH.md) · [Replay a wicket](https://krikbuzz-live-app.aman-matchday.workers.dev/?ball=1874) · [QA results and remaining risks](docs/AUDIT.md)

## Reviewer quick start

[Architecture and data model](ARCHITECTURE.md) · [Setup](#run-locally) · [Environment template](.env.example) · [Test logins](#test-logins) · [Feature status](#feature-status) · [AI usage log](#ai-usage-log) · [HTTP and WebSocket contract](#http-and-socket-contract)

1. [Open the demo](https://krikbuzz-live-app.aman-matchday.workers.dev/) in a private window. The simulator runs on the server. Watch the delivery number advance every 2.5 seconds.
2. Open **Ask** and enter “What happened on ball 1165?” Follow the replay link to compare the answer with the recorded score. This example uses the public archive. On a fresh local database, use a delivery number already shown in the feed.
3. Create a fan, predict the next over and check the leaderboard after settlement. Take the browser offline for eight seconds and reconnect to see the catch-up recap.

## Test logins

| Role | How to try it | What to check |
|---|---|---|
| Guest | Open the public link. No account required. | Live scores, Ask, replay, charts, leaderboard and offline scorecard |
| Fan | Select **Sign in → New here? Create an account**. Use a unique address such as `fan-<unique-id>@example.com`, a name and a new test password of at least six characters. Sign back in with those same details. There is no email verification step. | Chat, predictions, reactions and push subscription. Each reviewer has a separate prediction slot. |
| Admin on localhost | Copy `.env.example` to `.dev.vars`, fill in a new local `ADMIN_PASSWORD` and start the server. Sign in as `admin@example.test` with that password. For an automated check run `node --env-file=.dev.vars tests/contract.mjs`. | The admin can advance the simulator. A guest gets 401 and a fan gets 403. |

The hosted admin login stays private. The contract test generates a fresh fan automatically. Use the local server for tests that create accounts or advance the match.

## Feature status

| Requirement | Status on the hosted demo | Evidence or limitation |
|---|---|---|
| M1 · Auth and roles | Implemented | Bearer sessions, fan signup, server-side admin check |
| M2 · Live scoring | Implemented | Continuous five-over simulation, sequenced SQLite history, legal ball count and run rate |
| M3 · Realtime | Implemented and measured | [50 clients](docs/benchmark.json), [150 clients](docs/benchmark-150.json), ordered replay and gap recovery |
| M4 · Predictions | Implemented | One entry per fan and over, first-delivery lock, 10/3/0 scoring and live rankings |
| M5 · Fan chat | Implemented | Live fan-out, five attempts per ten seconds, moderation, HTTP 422 for abuse |
| M6 · Commentary and Ask | Implemented with fallbacks | AI phrase reuse, asynchronous refinements and answers computed from the archive |
| M7 · Mobile experience | Implemented and browser tested | Responsive, keyboard and axe checks. [Test scope](docs/AUDIT.md) |
| G1 · Redis and two gateways | Not implemented | One Durable Object coordinates the match. [Scaling plan](ARCHITECTURE.md#scaling-and-operations) |
| G2 · Innings summary | Implemented | Three computed highlights with AI ordering |
| Bonus · Push, offline PWA and voice | Implemented | [Verified wicket](https://krikbuzz-live-app.aman-matchday.workers.dev/?ball=1874), offline scorecard after first visit, voice on supported browsers. Permissions apply. |

## AI usage log

Development on 27 December 2026 used OpenAI Codex extensively. The following records the scope of that assistance and the checks performed.

| Development task | Assistance and checks |
|---|---|
| Planning and implementation | Codex helped design the stack and wrote substantial portions of the React UI, TypeScript cricket engine, Worker routes, SQLite storage, WebSocket replay, AI integration and PWA. |
| Feedback and debugging | The project owner supplied the brief, hosting constraints, visual direction and examples of incorrect chat answers. Codex used those cases to revise delivery lookup, follow-up questions and score calculations. |
| Validation and delivery | Codex wrote and ran automated tests, reviewed screenshots, deployed the Worker, measured fan-out and prepared documentation. See the [verification report](docs/AUDIT.md) and [walkthrough](docs/WALKTHROUGH.md). |

At runtime, the deployed Worker calls Cloudflare Workers AI with `@cf/ibm-granite/granite-4.0-h-micro`. The [prompts and validation code](src/server/ai.ts) cover four tasks.

| Task | Model input and output | Guardrail or fallback |
|---|---|---|
| Commentary | Delivery facts and a restricted vocabulary produce phrases. | The server validates phrases and fills in names and numbers. Cached variants and factual templates keep each ball moving. A fresh inference per delivery is not guaranteed. |
| Ask | For general questions, classify a question into a supported intent. Explicit deliveries and many cricket phrases resolve directly. | TypeScript computes statistics from one snapshot. Unsupported requests get a refusal. |
| Moderation | A normalized local filter catches obvious abuse. Production sends remaining chat text for an ALLOW or BLOCK decision. | A blocked post returns 422. An invalid or unavailable model verdict returns 503 without publishing. Local development uses the filter alone. |
| Summary | Rank three computed innings highlights. | Only a complete ordering of the three known keys is accepted. Otherwise the original order is used. |

## Match centre tour

- **Match centre** shows the score, free hits, chase equation, batter and bowler stats, filters and opt-in spoken calls. The app caches the scorecard offline and recaps missed deliveries after a disconnect.
- **Scorecard** shows fall of wickets, extras, runs per over and three innings highlights. Open any player to see matchups and individual deliveries.
- **Insights** compares both innings on a scoring chart. Scrub, play or share a delivery, including earlier matches. The projected total or chase probabilities use 2,000 independent finishes sampled from the simulator's outcome distribution. They never influence the next live ball.
- **Leaderboard** includes match and all-time standings, a personal history of the last 30 predictions and links to settled overs recorded since the results table was introduced.
- **Ask the match** accepts typed questions and voice input in English and Hindi on supported browsers. Answers are in English with optional speech playback and a link to the underlying score at that instant.

![Krikbuzz Live on desktop](docs/desktop.png)

[Phone screenshot](docs/mobile.png) · [Ask on mobile](docs/ask.png) · [Scoring chart](docs/insights.png) · [Player matchup](docs/player.png) · [50-client report](docs/benchmark.json) · [150-client report](docs/benchmark-150.json)

## Verified deployment

On 27 December 2026, one load generator connected to the public endpoint. A fifth of clients went offline for eight seconds, then resumed from their own cursors. Every expected copy arrived in order. Both runs recorded zero gaps, duplicate deliveries or unexpected disconnects.

| Clients | Duration | Sequences | Expected copies | Replays | Median | p95 | Max live delay | Largest ball gap |
|---|---|---|---|---|---|---|---|---|
| 50 | 60 s | 1850–1874 | 1,250 | 40 | 102 ms | 125 ms | 162 ms | 2502 ms |
| 150 | 75 s | 1872–1902 | 4,650 | 120 | 130 ms | 148 ms | 342 ms | 2502 ms |

The harness compares the socket stream with HTTP history. It approximates the server clock with the fastest of five round trips and excludes replay from latency figures. These measurements apply to one test location. Both runs used Worker version `33b1ddce-e4f3-424a-ad46-70c2313cbdc0`. They overlapped for three deliveries.

A production Web Push reached a dedicated Chrome profile through Firebase Cloud Messaging for [wicket 1874](https://krikbuzz-live-app.aman-matchday.workers.dev/?ball=1874). The test checked that sequence against its stored match. Public Playwright checks covered six screen widths, offline reload, replay and accessibility checks with axe. The local test uses simulated voice input and speech output.

## Run locally

Use Node.js 24 and npm. The default development environment stores SQLite data under the ignored `.wrangler` directory. It uses local factual commentary, a basic profanity filter and deterministic question matching so it works without a provider account. Production uses Cloudflare Workers AI.

```sh
npm ci
cp .env.example .dev.vars
# Optionally set ADMIN_PASSWORD in .dev.vars before starting for admin tests
npm run dev
```

Open http://localhost:8787. The [.env.example](.env.example) template lists the settings. Wrangler reads the private copy named `.dev.vars`. Leave admin fields empty for guest and fan use. For frontend hot reload, also run `npx vite` and use its URL. To test admin features, set `ADMIN_EMAIL` and a strong random `ADMIN_PASSWORD` in the private `.dev.vars` before starting. The first admin login provisions the account. Public signup always creates fans. The admin password is hashed on first use, so changing an environment variable alone won't rotate an existing admin password.

## Test

```sh
npm run typecheck
npm test
npm run build

# With the local server running
npm run test:contract
# Requires ADMIN_EMAIL and ADMIN_PASSWORD in .dev.vars
npm run test:settlement
npm run test:browser
npm run test:features
npm run test:resilience
npm run test:replay
npm run test:grounding
npm run test:ask
npm run test:load -- --clients 50 --duration 60
```

- The unit suite covers seeded replays, legal balls, strike, extras, wickets, chases, ties, buckets, AI validation, refusals and highlights.
- The contract test creates a temporary fan account and writes predictions and chat to the chosen environment. Use `node --env-file=.dev.vars tests/contract.mjs` to include the admin path. The settlement test only runs on localhost and advances the match using the admin login.
- The resilience test runs on localhost and exercises narrow layouts, expired sessions, failed requests and unavailable browser storage. The replay test compares a live socket with a reconnecting one. To trigger a delivery during local replay, unset `BASE_URL` and run `node --env-file=.dev.vars tests/replay.mjs` with local admin credentials configured.
- The grounding test checks answers against the exact delivery sequence returned by the API. It can run against production without creating an account.
- The browser test uses installed Chrome through Playwright and axe-core. It checks six viewport widths, keyboard interaction, offline reload and reconnect. It exercises signup, chat and a simulated speech transcript on localhost. Real speech recognition requires microphone permission and a compatible browser.
- Run the public benchmark with `BASE_URL=https://krikbuzz-live-app.aman-matchday.workers.dev npm run test:load -- --clients 50 --duration 60`. Keep the service deployed throughout the measurement. The public browser check uses the same variable and skips account creation.

## Deploy

Use your own unique production Worker name in `wrangler.jsonc` if deploying a fork. Sign in with `npx wrangler login`, then run `npm run deploy`. Set the admin secrets using `npx wrangler secret put ADMIN_EMAIL --env production` and `npx wrangler secret put ADMIN_PASSWORD --env production`. Keep production values out of source control. Open the match once to initialize its first alarm. Subsequent deliveries continue without any browsers connected.

Cloudflare serves the Vite build and routes `/api/*` and `/ws` to the Worker. Production requires SQLite Durable Objects and an AI binding. There is no separate database, Redis service or browser-visible AI key.

### Wicket alerts

Tab-only notifications work without a login. For optional Web Push, run `npm run push:keys` once after creating `.dev.vars`. This generates the key pair locally. Restart the local server. Publish the secret to your own Worker using the following command.

```sh
node --env-file=.dev.vars -e "process.stdout.write(process.env.VAPID_KEYS)" | npx wrangler secret put VAPID_KEYS --env production
```

The public deployment already has a key. Push registration needs a signed-in user and an explicit browser permission. The server accepts supported browser push endpoints over HTTPS, sends after the live broadcast and expires subscriptions when the match cycle changes. This demo caps push at 40 registrations per match and uses a 20-second notification lifetime. Check the contact URL in `src/server/index.ts` when deploying a fork.

`npm run test:push` uses a local admin login, a disposable fan and a dedicated Chrome profile. It advances the local simulator until a wicket. `npm run test:push:live` creates a fan on the linked public demo, waits for a naturally occurring wicket, verifies its notification against the archive and unsubscribes. Both require network access to the browser push service.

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
| GET | `/api/matches/demo/moments/:seq` | Delivery sequence and its match cycle's stored balls |
| GET / POST | `/api/matches/demo/alerts` | Public key or signed-in registration with action, cycle and subscription. Disable with action and endpoint |
| POST | `/api/matches/demo/reactions` | Signed-in `{cycle,reaction}` with Cheer, Fire or Clap |
| POST | `/api/matches/demo/predictions` | `{innings,over,bucket}` for a signed-in fan. Optional cycle guards stale requests |
| GET | `/api/matches/demo/predictions/me` | Current fan's saved choices and awarded points |
| GET | `/api/matches/demo/leaderboard` | `{leaderboard}` for this match cycle. Add `?scope=all` for lifetime rankings |
| GET / POST | `/api/matches/demo/chat` | Last 60 messages or authenticated `{text}` submission |
| POST | `/api/matches/demo/ask` | `{question}` → `{answer,asOf,cycle,kind}` with optional player and replaySeq |
| POST | `/api/matches/demo/simulate` | Admin only. Advances one delivery |

Errors carry an `error` field. Invalid data returns 400, missing sessions 401, unauthorized roles 403, unknown matches 404, duplicate or locked predictions 409, abusive chat 422 and throttled requests 429. A moderation outage returns 503 without publishing the message. The chat limit is five attempts in a sliding ten-second window per user.

Connect to `wss://krikbuzz-live-app.aman-matchday.workers.dev/ws?matchId=demo&since=42`. Each delivery is a JSON event with type `ball`, an integer `seq`, one-based innings and over, player names, runs, extras, legality, commentary, resulting score and the simulator's millisecond timestamp. Only ball messages advance the cursor. A `commentary` patch references `ballSeq`. Other events include `poll`, `reaction`, `chat`, `leaderboard`, `prediction_result`, `innings_end`, `summary`, `match_end`, `match_start` and `sync_complete`.

## How Ask resolves questions

The browser calls `POST /api/matches/demo/ask`. The Worker uses [Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai/) via the production AI binding. The model identifier is `@cf/ibm-granite/granite-4.0-h-micro`. General questions use intent classification and server-side scoring functions. No model response supplies the numerical result.

An explicit delivery number is a global sequence across demo repeats. A question such as “What happened on ball #1165?” looks up the stored delivery. “Who is the top scorer through ball #1216?” rebuilds the scorecard only through that delivery. Dismissal lookups distinguish a recorded wicket, an active batter, a completed not-out innings and a player who has yet to bat. “Best bowler” ranks by wickets and displays tied leaders.

The UI optionally includes `context: {asOf, player}` from the preceding factual answer for follow-ups such as “Who took his wicket?”. A greeting leaves that context intact. Responses distinguish the score snapshot (`asOf`) from the exact replay target (`replaySeq`). A message with no match evidence has no replay button. Run `npm run test:ask` against localhost or set `BASE_URL` to the linked public deployment to check the archived examples and replay controls.

## Walkthrough

**How does replay avoid losing the next live ball?** One Durable Object owns the demo and its monotonically increasing sequence across cycles. It commits a delivery and any prediction settlement in one synchronous SQLite transaction before broadcasting. While a socket catches up, the server excludes it from live broadcasts and sends ordered batches of up to 256 deliveries. It yields between batches and reads any new deliveries from the same log. The last batch, `sync_complete` snapshot and switch to live broadcasts happen in one uninterrupted turn. New visitors load the current snapshot first. A reconnect sends the last applied sequence. The client ignores duplicate deliveries and reconnects on a gap. HTTP history streams in batches against a fixed upper sequence.

**How does the game work?** The alarm targets a 2.5-second cadence. Each side gets 30 legal balls. Wides and no-balls add an extra without consuming a legal ball. The simulator models bowled wickets, free hits, strike rotation, all-outs, ties and early chases. A new cycle swaps the team batting first. This is a synthetic match with a simplified dismissal model.

**How do predictions lock?** The next eligible over is exposed in `nextPrediction`. Its first delivery locks it, including an illegal delivery. Server validation and insertion run in one synchronous turn. The unique key includes fan, cycle, innings and over. Buckets `0-5`, `6-10` and `11+` earn 10 points for an exact hit, 3 for an adjacent bucket and 0 otherwise. Started partial overs settle on innings end. Unplayed predictions are void. Rankings use points, exact hits and earliest entry.

**How are invented statistics prevented?** The Granite model classifies questions into a bounded set of intents. TypeScript resolves players, ties and statistics from a single stored game snapshot. Unsupported questions get a refusal. The model cannot execute SQL or provide final numbers. Commentary uses outcome-specific, validated AI phrases with actual player names and figures. The live score never waits for AI. Cached phrases cover repeated events, and an optional fresh call updates commentary while fans are watching, capped at 4,000 calls per UTC day. A factual line covers cache warm-up and outages. AI orders three computed highlights after each innings.

**What breaks first at 100,000 fans?** The single object's broadcast loop, queued bytes and socket capacity become bottlenecks. Keep a single scorer and a durable delivery log. Partition spectators across gateway instances with a shared event stream and replay cursors. Isolate moderation and chat throughput, aggregate leaderboards and load-test reconnect bursts. The present deployment uses one coordinator. It does not use Redis. Wicket alerts use the browser push service.

**Operational limits.** Check Workers logs and the Cloudflare dashboard for alarm delays, AI failures, SQLite storage, row usage and request quotas. The daily simulator volume is about 34,560 deliveries. History grows continuously. Long-term operation requires archiving delivery history or expanding storage. Very old socket cursors require proportional replay work. SQLite persists the chat limit across restarts. Every 240 deliveries, the Worker removes expired sessions and inactive chat windows. Reaction counters and other in-memory throttles reset on restart. Offline mode caches the public shell and last scorecard only. Live actions require connectivity. Speech recognition depends on the device and may use its browser's speech service.
