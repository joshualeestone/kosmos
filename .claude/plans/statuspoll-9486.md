# statuspoll-9486: the board stops holding its thread on its own tmux reads (kosmos#9486)

## Why
On 2026-12-01 Josh saw "tmnt isn't answering" twice (09:50 and 10:48 CST). The board's own
`[loop-held]` lines: 34.5 s and 31.8 s held, 86 to 89% of it inside the board's own synchronous
child calls. Every `[slow-spawn]` over 1 s was `execFileSync tmux` reached through `safeRoster()`'s
blocking `snapshot()` (one list-panes plus one capture per agent).

GET /api/status was already non-blocking (#7693). The named callers in the two windows were:
- 09:50: the usage poll's agent walk (usagepoll -> agentsByAccountWalk -> knownAgentNames -> safeRoster), 5.6 s;
- 10:48: POST /api/report (1.4 s) and the stuck-input sweep (1.15 s).
The log names only calls over 1 s; about 25 s per window is not attributable from it.

## What
1. `sweepRoster()` (the sweeps' 20 s reading) is filled by an async round (`safeRosterUnheld`, built
   on `status.snapshotUnheld`), one at a time, never waited on. Under 20 s old it answers; otherwise
   null ("could not read", which every reader skips). The poll starts a round when the reading nears
   its TTL (margin: twice the last round, 4 to 10 s), about one per 16 s, while a LAZY reader (sweepRoster()) asked in
   the last 90 s; readers that await (sweepRosterWait) never keep it running. Both kinds count toward the refusal line. The outside-agents read before each timed usage poll awaits a round. The start-up plan
   keeps its own fresh walk. The idle-retire view awaits a round (`sweepRosterWait`).
2. The usage poll's plan walks agents from that shared reading (`readRoster`); no reading makes the
   walk incomplete, so the account is asked. A reading under 20 s old can miss an agent started since,
   so that account may go unasked for one poll. The auto-balance mover keeps its own fresh walk.
3. POST /api/report reads from a non-blocking gather that starts after it arrived (`snapshotUnheld({ after: true })`):
   one such gather at a time, shared by every report arriving before it starts, so reports keep their order
   and a burst costs at most two gathers.
4. The stuck-input sweep decides from a non-blocking read; it still re-reads before typing.
5. Gemini quota sweep skips on null (null as [] emptied its answer book).
6. Refusals are said in the board log after 2 min, and the recovery is said.

## Review 3 changes
- Cost: the four minute sweeps AWAIT the reading (sweepRosterWait), so steady state is about one round per stale ask,
  shared, as before; the poll runs only while a lazy reader (permgrow, Antigravity quota, Assigner, the usage plan) asks.
  A failed round is followed by the next no sooner than 10 s later, from the poll or a lazy reader (review 4).
- Review 4: awaiting readers record refusals and recoveries too; the slow-tmux proof sleeps 2 s per call against a
  1 s bound.
- The triggered empty-account usage read walks with the auto-balance tick's own fresh walk.
- Known gap, deferred: a report arriving while a report gather runs waits for that one and its own (each bounded:
  list-panes 5 s kill, captures 2.5 s). agy's report bridge times out at 1.5 s, but it is fire-and-forget (marker
  recorded before the POST, answer never read) and the board records a report whether or not the client still waits,
  so a timeout loses nothing. Not measured under load.

- Review 5: awaiting readers honour the 10 s failed-round wait too; the usage plan PEEKS the reading (no ask, no round),
  since its outside-agents read has just awaited one; the slow-tmux proof's capture sleeps 1 s (inside the gather's
  2.5 s wait), its list-panes 2 s. The `after` gathers' two-per-burst bound is their own chain's: they never join
  GET /api/status's gather.

- Review 6: each report gather answers within a 15 s ceiling ("could not see" past it; the next starts), so no report
  can wait on a hung chain; the idle-retire Settings view tries again inside the failed-round wait rather than show an
  error. Deferred again: report latency under load (as review 3), and the ordering of back-to-back hooks (proven by the
  burst test's arrival order, with its control).

- Review 7: the Antigravity quota tick (every minute, every board) and the Assigner (every minute while on) asked
  lazily, so the poll never stopped; both now await the shared reading in their timer before the tick. Only permgrow
  asks lazily. Report clients, read for the latency deferral: the Claude hook sends detached (15 s ceiling; its one
  foreground send, at session start, allows 12 s), codex allows 5 s, agy's 1.5 s is fire-and-forget. A report waits for
  at most two gathers, each under the 15 s ceiling and normally well under 1 s; still not measured under load.

- Review 8 (the last round under the 8-round cap): the Antigravity timer guards with the tick's own resumeEnabled
  before reading (review 7's prefetch read on every board, test and dry-run boards included); each shared round
  answers within a 15 s ceiling as a report's gather does, and a read that threw says why in the board log. NOT
  reviewed by a further blind round (cap); leftovers on the follow-up card.

## Not in this branch (next)
- A gathered snapshot still makes some synchronous tmux calls (review 1): up to GATHER_LIVE_READS (3)
  `capturePane` calls for a pane mid-restart or a failed capture, the colour read of an input box whose
  text changed (same budget), and `list-sessions` for a working tied Claude card's step. On a 1 s-per-call
  tmux that is up to about 3 s held per round in the worst case, against about 15 s per stall before.
  The slow-tmux proof covers the common case (one pane, a capture that answers), not this budget path.
- `list-sessions` read inside the gathered snapshot (status.js session start, 2 of roughly 30 slow calls).
- The other direct `safeRoster()` sweeps (first-reply nudge, connection-lost heal, feedback nudge) and routes.
- Sends and starts stay synchronous by design.

## Proof
server.sweeproster-unheld-9486.test.js: a 1 s-per-call fake tmux keeps the thread turning during a
round (control: the blocking read holds it 2.2 s; mutant: a blocking round fails it). Own versus joined
gather, promised roster in the stuck sweep, refusal line, Gemini book; each with a control or mutant.
