# Krikbuzz Live • demo guide

[Open the live match](https://krikbuzz-live-app.aman-matchday.workers.dev/) · [Replay the verified wicket](https://krikbuzz-live-app.aman-matchday.workers.dev/?ball=973) · [Inspect its deliveries](https://krikbuzz-live-app.aman-matchday.workers.dev/api/matches/demo/moments/973)

## A three-minute demo

1. **Follow a ball.** Start in Match centre. Show the live run rate, current batters, bowler and recent balls. Tap a batter to see the head-to-head breakdown. A wide or no-ball changes the total and leaves the legal ball count unchanged.
2. **Make a prediction early.** Sign up as a fan. Pick a runs bucket for the next over. Watch the vote counts, then return after settlement to show the awarded points and replay the final delivery from Leaderboard. If the chase ends early, unplayed overs are void.
3. **Prove recovery.** With the Live indicator visible, use the browser network panel to go offline for eight seconds. Open Scorecard and refresh. Restore the network. Show the missed deliveries recap, replay the featured moment and return to live.
4. **Check the numbers.** Ask “Who is the top scorer?” and “How many runs in the last over?” Open the answer's replay link. Ask “Who will win tomorrow?” to demonstrate the refusal. Hindi input such as “स्कोर क्या है?” also works, with answers in English.
5. **Show the difference between records and estimates.** Open Insights, drag the timeline, compare the teams on the chart and share a ball. First-innings projections and chase probabilities come from 2,000 simulated finishes. They are labelled estimates and never feed the factual Q&A.
6. **Show fan features.** Open two tabs for synchronized chat and reactions. The bell offers a tab-only alert or browser push for one match. Listen reads short calls from the live feed. Speech and system notifications depend on browser support and permissions.

## Three technical questions

**What if a ball lands while a fan reconnects?**

A single Durable Object owns the sequence and score for demo. It inserts each ball and settles predictions in a synchronous SQLite transaction before fan-out. The reconnecting browser sends its last applied sequence. The server keeps that socket out of live broadcasts while sending the missing rows in order, up to 256 at a time. A 10 ms pause between batches lets alarms and other fans make progress. Each batch checks the latest sequence, so any delivery that arrived during the pause gets replayed too.

The final batch, `sync_complete` snapshot and switch to live broadcasts happen in one uninterrupted turn. The browser tracks the cursor and recap counts, checks for gaps and duplicates, then adopts the snapshot and updates its offline copy. Match resets never reset the global sequence. The [public replay check](AUDIT.md) exercised a 1,300-delivery backlog.

**How do you stop invented statistics?**

The server takes one immutable snapshot per question. Explicit references such as the last wicket or an over number resolve directly against that history. Workers AI can classify paraphrases into supported intents. Server code chooses actual players, counts runs and wickets and handles ties. The API returns the snapshot's sequence as asOf. A read-only integration test independently totals the archive through that sequence. Unsupported requests receive a refusal. Language classification can still misunderstand a paraphrase.

For commentary, the score goes out immediately with a validated phrase for that delivery. An asynchronous generation may refine it using a restricted vocabulary. The server supplies names and numbers. A factual fallback covers outages and AI cache warm-up. The innings summary orders three computed highlights.

**What would break at 100,000 fans?**

One object would run out of socket capacity or fall behind on sending copies. A reconnect burst from old cursors also consumes memory, database reads and outgoing bandwidth. I would retain a single writer per match, publish sequenced events to multiple gateway instances and partition fans among them. Redis Streams could retain a short replay window, with older history fetched in batches from durable storage. Each gateway would buffer live events during replay, merge by sequence and disconnect slow consumers with a resume cursor. Chat, subscriptions and leaderboard aggregation would have separate workers and budgets.

The current free deployment runs a single coordinator. The measured 150-client result describes this particular run. It cannot establish latency for 100,000 spectators.

## Reproduce the checks

From the project root after installing dependencies, run the following public read-only checks.

```sh
export BASE_URL=https://krikbuzz-live-app.aman-matchday.workers.dev
npm run test:grounding
npm run test:ask
npm run test:replay
npm run test:load -- --clients 50 --duration 60
npm run test:browser
npm run test:features
```

The full local verification commands and Web Push setup are in the [README](../README.md). Keep secrets private. No admin login is needed for the public walkthrough.
