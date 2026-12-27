# Krikbuzz Live architecture

[Live demo](https://krikbuzz-live-app.aman-matchday.workers.dev/) · [Setup and API](README.md) · [Measurements](docs/AUDIT.md) · [Walkthrough](docs/WALKTHROUGH.md)

A single match coordinator gives every fan the same ball order. The public match ID stays `demo`. Each five-over India–Australia game has a new `cycle` and the delivery sequence `seq` increases across all cycles. A link to [ball 1165](https://krikbuzz-live-app.aman-matchday.workers.dev/?ball=1165) therefore keeps referring to the same event.

## System diagram

```mermaid
flowchart TD
    Browser["React client on phone or desktop"]
    Cache["Service worker and local score cache"]
    Edge["Cloudflare Worker and Vite assets"]
    Match["Match Durable Object named demo"]
    Alarm["Durable Object alarm every 2.5 s"]
    Engine["Shared TypeScript scoring engine"]
    DB[("SQLite inside the Durable Object")]
    AI["Workers AI · IBM Granite"]
    Push["Browser push service"]

    Browser <-->|"Offline shell and last score"| Cache
    Browser <-->|"HTTPS API and WebSocket"| Edge
    Edge <-->|"Forward API and socket upgrade"| Match
    Match -->|"Schedule next tick"| Alarm
    Alarm -->|"Advance one delivery"| Match
    Match <-->|"Apply outcome or rebuild game"| Engine
    Match <-->|"Commit ball and settle over, read replay"| DB
    Match <-->|"Commentary, intent, moderation, highlights"| AI
    Match -->|"Wicket after live broadcast"| Push
    Push -->|"Opt-in notification"| Cache
```

Cloudflare serves the static bundle and handles `GET /api/health` at the edge. The other API routes and WebSocket upgrades go to the same [Match object](src/server/index.ts). The first match request starts the alarm. Subsequent ticks require no open browser, local server or external scheduler. A new object instance reconstructs the active game from the last cycle's persisted outcomes. A match request can restart a missing alarm.

## Delivery and reconnect

1. The simulator draws an outcome and applies it to a copy of the game using [deliver](src/shared/cricket.ts). Both wides and no-balls advance `seq` and add one extra. Only legal deliveries advance the over and run-rate denominator.
2. One synchronous SQLite transaction records the ball. On the final delivery of an over it also records the total and settles predictions. A failure leaves the old in-memory game in place.
3. The coordinator adopts the new game and broadcasts the ball with validated cached commentary or a factual template. Push and AI requests run asynchronously. A later commentary update references `ballSeq` and cannot advance the cursor.
4. A new viewer fetches the current snapshot. On reconnect [the client](src/client/live.ts) supplies its last applied sequence to `/ws?matchId=demo&since=<seq>`. The coordinator excludes that socket from broadcasts and replays strictly greater sequences in ascending batches of up to 256. During a 10 ms pause between batches, the next alarm can add a ball. The next read includes it.
5. The final batch, `sync_complete` snapshot and return to the broadcast set share one synchronous turn. The browser checks sequence continuity, ignores duplicates, retries gaps and displays a missed-ball recap. HTTP history uses a fixed upper sequence so the stream finishes even while the match continues.

For example, a fan offline after #1200 who reconnects at #1204 receives #1201–1204 before the live stream. If #1205 commits before the final replay read, it belongs to replay. Otherwise the fan receives it live.

## Data model

All rows belong to the single match object. Each additional match would need its own named instance and routing. IDs below describe the application relationships. The schema is created in [index.ts](src/server/index.ts) and [auth.ts](src/server/auth.ts).

| Table | Key | Purpose and relationships |
|---|---|---|
| `users` | `id`, unique `email` | Name, bcrypt password hash and server-assigned role |
| `sessions` | `token_hash` | User ID and indexed expiry. Bearer tokens expire after 24 hours. |
| `balls` | `seq` | Cycle's first sequence in `start` and delivery JSON in `data` including outcome, player names, timestamp, score and commentary |
| `predictions` | `user_id, cycle, innings, over` | One choice, settlement status and points. An over index supports locking and settlement. |
| `over_results` | `cycle, innings, over` | Total and closing ball sequence for historical predictions |
| `chat` | `id` | User ID, approved text and timestamp. The last 60 messages load on reconnect. |
| `chat_windows` | `user_id` | Timestamps of recent attempts and indexed last update |
| `commentary_cache` | `event` | Validated phrases by outcome and counts of daily live generation attempts |
| `innings_summaries` | `seq` | Three computed highlights and ordering for the completed innings |
| `alerts` | `endpoint` | User ID, cycle and browser subscription. Registrations expire on cycle change. |

The live score and leaderboard are derived views. Score history is reconstructed by applying outcomes in order. Rankings aggregate settled predictions. Reaction counts are held in memory and can reset after an object restart. Chat and lifetime rankings span successive cycles of the same demo.

## Consistency and permissions

- **Predictions** use the server's next eligible over. Even an opening wide locks that over. The eligibility check and unique insert run together after authentication. The composite key rejects simultaneous duplicates. Correct, adjacent and distant buckets earn 10, 3 and 0 points. A started partial over settles when the innings ends. Unplayed overs are void.
- **Accounts** use public fan signup and a separately configured admin. A session lookup checks the stored role before `POST /api/matches/demo/simulate`. The browser keeps the token in session storage. The server stores its SHA-256 digest. Private configuration belongs in local Wrangler variables or production Worker secrets.
- **Chat** limits attempts per fan to five in a rolling ten seconds, including messages blocked during moderation. Production checks the local filter and asks Workers AI about remaining messages. The server stores and broadcasts only approved messages. Every 240 deliveries it removes expired sessions and old rate windows.
- **Offline mode** caches the versioned shell and fonts. A validated public snapshot supplies the last scorecard. Signed-in requests and API responses stay out of the service worker cache.

## How an answer earns its numbers

[Question parsing](src/server/questions.ts) resolves delivery references and follow-up context. A request for an earlier game finds its opening sequence with one indexed lookup and reads that cycle in order. The scorer reconstructs the requested point in time. [Statistics](src/server/stats.ts) select the correct team, innings and period. [Workers AI](src/server/ai.ts) can classify general wording into an allowed intent. TypeScript computes the answer and attaches the evidence sequence. Unsupported questions receive a refusal. A misunderstood intent can still select the wrong statistic.

Commentary uses a restricted vocabulary for each outcome. A fresh model call can refine a delivery for active viewers within a 4,000-attempt daily budget. Highlight generation ranks three computed facts. A missing or invalid response leaves the computed facts intact. The [AI usage log](README.md#ai-usage-log) explains the fallback for each task. Score projections are separately labelled estimates based on 2,000 simulations.

## Scaling and operations

| Decision | Benefit | Cost or next step |
|---|---|---|
| Single writer and SQLite | Total order and atomic settlement without a second service | The broadcast loop, socket count and queued bytes constrain one object. No Redis or second gateway is deployed. |
| Retain every delivery | Stable replay links, historical Q&A and exact reconnect | Storage grows over time. Replaying from a very old cursor costs reads and bandwidth proportional to the backlog. |
| Cached AI phrases | Keeps model latency off the scoring path | Repeated outcomes can sound similar. The local setup uses deterministic fallbacks. |
| Five-over synthetic matches | Reviewers can see a chase and settlement quickly | Simplified wickets and extras. These events represent a simulation. |

**At 100,000 viewers** keep one scoring writer, publish each committed sequence to a durable stream and distribute fans among WebSocket gateways. Each gateway would buffer new events while fetching missing history, merge by sequence and disconnect slow consumers with a resume cursor. Move chat, push and standings aggregation away from the writer. Test regional latency, reconnect storms and backpressure before making a capacity claim.

**Free hosting through January 31** depends on traffic and provider limits. At 2.5 seconds per ball, a full day produces about 34,560 balls. Ball inserts plus alarm scheduling account for roughly 69,120 row writes per day. Over totals and summaries add about 7,000 under typical play. Commentary refinements, indexes, accounts and fan actions consume additional quota. Compare usage with the [Cloudflare pricing table](https://developers.cloudflare.com/durable-objects/platform/pricing/), including the free daily limits of 100,000 written rows and five million reads.

A sample of 600 public deliveries on December 27 averaged 462 bytes of JSON. A conservative 36 days at that rate yields about 575 MB of raw delivery data, before SQLite pages, ancillary tables and traffic. The [free SQLite object limit](https://developers.cloudflare.com/durable-objects/platform/limits/) is 1 GB. Actual usage and uptime will depend on traffic and service availability. Check database size, AI quota and alarm failures in Cloudflare. For longer operation, archive completed cycles by sequence range and verify replay against the archive before removing any hot rows.

**Liveness check** open [the match snapshot](https://krikbuzz-live-app.aman-matchday.workers.dev/api/matches/demo) twice about five seconds apart. Verify that `seq` advances. The health endpoint alone only verifies the edge route. A new deployment should preserve the Worker name, Durable Object binding and migration history to keep the existing archive.
