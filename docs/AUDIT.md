# Krikbuzz Live verification report

27 December 2026 · [Public build](https://krikbuzz-live-app.aman-matchday.workers.dev/) · [Walkthrough](WALKTHROUGH.md) · [Test commands](../README.md#test)

**Result** — Both public WebSocket runs met the one-second target from the test location. In the required 50-client run, the slowest live copy arrived in an estimated 162 ms. Reconnects recovered all missed deliveries in order.

## What changed

| Area | Problem | Fix and evidence |
|---|---|---|
| Mobile | Long fan names and large point totals crowded the leaderboard. The latest call and prediction cutoff were hard to find. | Adjusted the narrow layout, brought the latest commentary and replay link next to the current over, added innings labels and showed legal balls left to predict. [Phone view](mobile.png) |
| Startup | Blocked storage or an incomplete score cache could leave a blank screen. | Validate the cached game and fall back to tab memory. With storage disabled, the saved state lasts only while the page is open. |
| Accounts | A network error could clear a valid login. Expired credentials could leave signed-in controls on screen. Late responses could restore old predictions or ranks. | Retain the session during temporary outages, clear it on a confirmed 401, and ignore results for a previous fan or match. |
| Replay | Failed links were difficult to retry and selecting Insights again could leave a fan in the past. A long catch-up could delay live fans. | Added retry and return-to-live behavior. The URL follows the selected ball. The server sends batches of 256 with a pause between batches. The client keeps recap counts and adopts the final snapshot. |
| Scorekeeping | A wicket on the final ball could introduce a new batter. A winning no-ball could leave a free hit active. | End-of-innings logic now handles both cases. Active batters who have faced zero balls appear in the scorecard. |
| Ask | First-innings questions could return the chase score. Economy and highest-over questions could return the leading wicket taker or a batter. | Resolve team, innings and statistic separately. Compute from archived deliveries, including extras in the last N legal balls. [Mobile answers](ask.png) |
| Chat and server state | A restart cleared chat limits. Expired session rows accumulated. Delayed AI summaries could replace a newer summary. | Persist the five-attempt, ten-second chat window in SQLite, clean expired records every 240 deliveries and ignore stale summaries. |
| Offline | A cached shell could reference outdated assets after a release. | Version the shell from the build assets. Checked offline reload, both cached fonts, absence of API responses in Cache Storage and recovery after reconnect. |

## Recheck the reported questions

- Both “give stat of ball 1165” and “what happened on ball 1165” resolve to [Kuldeep Yadav bowling a dot to Travis Head](https://krikbuzz-live-app.aman-matchday.workers.dev/?ball=1165). Australia were 35/0 after 3.1 overs.
- Through #1216 Rohit Sharma led with 27. After a greeting, the follow-up about his dismissal stayed in the same match. He finished [42 not out from 21](https://krikbuzz-live-app.aman-matchday.workers.dev/?ball=1235).
- Through #1268 India had finished on 66/0. Their second over produced 18 runs. Australia's last six legal balls including intervening extras produced seven runs and one wicket. The test independently compared the scores at #1261 and #1268.
- Through #1283 Jasprit Bumrah led with two wickets for seven runs. “Most economical” is evaluated separately using runs conceded per six legal balls.

## Checks performed

| Environment | Coverage | Result |
|---|---|---|
| Local | TypeScript, production build and unit suite | Passed, 27 of 27 tests |
| Local API | Signup, login, fan and admin roles, logout, three simultaneous prediction submissions, locks, settlement, chat moderation and throttling | Passed. One prediction accepted and two duplicates rejected. Local moderation uses the fallback filter. |
| Local Chrome | Layout at 12 widths from 320 to 1280 px, chat composer, fixture accounts, storage failures, replay errors, session recovery and simulated speech | Passed |
| Public Chrome | Six viewport widths, keyboard navigation, axe checks, charts, archived replay links, offline reload and reconnect | Passed on the tested screens |
| Public Ask | Ten data checks and six chat prompts including a greeting, Hindi score request, refusal and historical delivery lookups | Passed |
| Public replay | A socket started 1,300 deliveries behind a second live viewer | Reached #1850 in order from cursor #548 and continued live |
| Public push | Fresh Chrome profile subscribed and received a wicket through Firebase Cloud Messaging | Matched [wicket #1874](https://krikbuzz-live-app.aman-matchday.workers.dev/?ball=1874) in the archive |

| Public clients | Duration | Live copies | Replayed | Missing / duplicate | p95 live delay | Peak live delay |
|---|---|---|---|---|---|---|
| [50](benchmark.json) | 60 s | 1,210 | 40 | 0 / 0 | 125 ms | 162 ms |
| [150](benchmark-150.json) | 75 s | 4,530 | 120 | 0 / 0 | 148 ms | 342 ms |

The load generator disconnected one in five sockets for eight seconds. It compared sequences against HTTP history and estimated clock offset from the fastest of five round trips. The runs overlapped for three balls. Neither run had unexpected disconnects. The largest interval between deliveries was 2.502 seconds. Results cover one location and short runs on Worker version `33b1ddce-e4f3-424a-ad46-70c2313cbdc0`.

## Recommended follow-up, in order

1. **Protect the always-live demo.** Monitor alarm gaps, storage, row usage and AI quotas. At a 2.5-second cadence the archive grows by roughly 34,560 deliveries a day. Archive older matches with a sequence index before storage fills so existing replay links and recovery still work.
2. **Test real phones.** Verify microphone prompts, keyboard overlap, VoiceOver, TalkBack, install and background notifications on iOS and Android. Include Safari and Firefox. One local push attempt timed out with a reused profile. Fresh local and production profiles passed. The cause of that timeout remains unconfirmed.
3. **Keep expanding answer checks.** Add ambiguous names, mixed Hindi and English, and multi-turn questions to the recorded examples. The model can still misclassify unfamiliar language. Track refusals separately from answers that select the wrong statistic.
4. **Measure sustained traffic before expanding.** Run longer tests from multiple regions with reconnect bursts. The current deployment has one match coordinator. For a much larger audience, partition sockets across gateways while keeping a single writer and an ordered replay log. The current tests establish no capacity guarantee for 100,000 fans.
