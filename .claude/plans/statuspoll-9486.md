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
   null ("could not read", which every reader skips). A poll every 10 s keeps it fresh while a sweep
   asked in the last 90 s. The idle-retire view awaits a round (`sweepRosterWait`).
2. The usage poll's plan walks agents from that shared reading (`readRoster`); no reading makes the
   walk incomplete, so the account is asked. The auto-balance mover keeps its own fresh walk.
3. POST /api/report reads with its own non-blocking gather (`snapshotUnheld({ own: true })`).
4. The stuck-input sweep decides from a non-blocking read; it still re-reads before typing.
5. Gemini quota sweep skips on null (null as [] emptied its answer book).
6. Refusals are said in the board log after 2 min, and the recovery is said.

## Not in this branch (next)
- `list-sessions` read inside the gathered snapshot (status.js session start, 2 of roughly 30 slow calls).
- The other direct `safeRoster()` sweeps (first-reply nudge, connection-lost heal, feedback nudge) and routes.
- Sends and starts stay synchronous by design.

## Proof
server.sweeproster-unheld-9486.test.js: a 1 s-per-call fake tmux keeps the thread turning during a
round (control: the blocking read holds it 2.2 s; mutant: a blocking round fails it). Own versus joined
gather, promised roster in the stuck sweep, refusal line, Gemini book; each with a control or mutant.
