# codexrefused-9880: a Codex agent whose provider refused its turn reads blocked, not Idle (kosmos#9880, the Codex half)

## The problem

kosmos#9880: a provider that refuses every turn of a conversation left the card on Idle for every runner but Meta
Muse. The Gemini half is its own branch (`geminirefused-9880`). This is Codex.

Measured 2026-12-06 (codex-cli 0.149.1, headless, a made-up key under a throwaway home, a recording notify program):
the API answered 401; Codex retried five times and ended the turn after 16 s; **the notify program fired nothing**
(it fires only for a turn that completes); the session file's last row is a `task_complete` with
`last_agent_message: null` and an `error` holding the API's sentence and `codex_error_info: "other"`.
Evidence: `~/work/workers/renettilley/codex-9880/` on the fleet's Mac.

So the reason is on disk and nothing calls Kosmos.

## The call

The board reads it. Its sweep already opens each Codex agent's session file once a tick (for the context ring and the
account badge), so no new hook, no trust record and no new timer are needed.

- `engine/codexsession.js`: the fold keeps `turnFailedAt` (the time of a `task_complete` whose `error` is not null) and
  `turnFailedCode`; a new turn (`task_started`), a good end and an interruption (`turn_aborted`) each clear them;
  `read()` returns both. The code is the HTTP status when the sentence starts "unexpected status NNN" and Codex's own
  kind when it is a plain lower-case word. The API's sentence is never returned.
- `engine/status.js`: `codexFailedTurnReport(reported, codexSess)` gives the reconcile a stand-in report (blocked, by
  auto, on "provider api (api_error)", owner provider, "Its last turn failed, so it is not answering: 401 other"),
  the same line the Claude, Grok and Gemini hooks file, unless the agent's record holds a report as new as the failure
  or newer. The sweep reads the Codex session before reconciling and reconciles from the stand-in. Nothing is written.
- It ends by itself: the next turn's `task_started` clears it in the file, and the card goes back to what its screen
  and record say.

Rejected:
- A Codex turn-end hook: each Codex hook needs a trust record computed per version, and a stale one stops the agent
  at launch on "Hooks need review". Whether such a hook fires on a failed turn is not measured.
- Filing a real report from the sweep: the sweep writes no reports today, and a filed block needs something to file
  the idle that ends it. A derived reading has neither problem.
- Reading the pane's screen: the words change with every version.

## Measured, and not

- MEASURED: the real session file from the refused turn, read through the new reader and the reconcile under a
  sandboxed store: `turnFailedAt` set, code "401 other", card state blocked with the words above.
- Tests: `engine/codexsession.test.js` (3 new), `engine/status.codexrefused-9880.test.js` (5). The 8 test files that
  name the sweep code I moved all pass.
- Mutations, each refused unless its target is found exactly once: 16, all red (two were green first and got a case).
- **NOT run: a board sweeping a live Codex agent in a pane.** The sweep's call is pinned by reading the source, not by
  a sweep. That is the weakest part of this branch.
- Not measured: a pane (the measurement was headless); a refused conversation, a rate limit or a usage limit (a 401
  only); a failure after a good model call inside one turn (codexsession's own note says the same); Codex versions
  other than 0.149.1 for the error's shape (the `error` key on a failed end was seen on 0.149 and 0.169 in 12-05's
  35 files).
- Windows: the same reader and sweep run there. Not run on Windows; said to Homer in the PR.

## Residuals, said

- Like the other runners' automatic block, it replaces an OLDER wait the agent filed on purpose, until the next turn.
- An agent that never gets another turn stays blocked. That is true: it is not answering.
- The phone and the room see what any automatic provider block shows; nothing new was added for them.
- Weakest premise: that the newest session file for the agent's folder is the conversation it is in. A second Codex
  run started by hand in the same folder would be read instead (the reader's existing rule).
- What would change my mind: a Codex version that writes a failed turn another way, or a healthy agent shown blocked.

## Review round 1 (blind, read only): 0 BLOCKER, 1 MAJOR, 3 MINOR, 3 NIT. "Ship: no" until the MAJOR is settled

- MAJOR, fixed: a repaired and restarted Codex agent stayed blocked with nothing to end it. Codex writes its session
  file at the first turn, not at launch, so after a restart the newest file is still the old run's; a restarted Codex
  agent files no report until a turn completes; and automatic work (the Assigner, the nudges) is handed to idle cards
  only. Before this branch that agent read Idle and was fed. Now the failure is dropped when the agent's run started
  after it (the tmux session's creation time, which the sweep's own session list already holds) or when its job file
  was rewritten after the session file (the existing `writtenBeforeJob` rule: an account reconnect or move, a model or
  provider change). Both are read only for a session that holds a failure. Tests through the session-list seam and
  the job fixture; 8 mutations, all red.
  **Left, and said:** where the run's start cannot be read (no tmux: Windows) and the job was not rewritten, a
  restarted agent keeps the block until its next turn. A person's or a room's message still reaches it and ends it.
- MINOR, left and said: a `codex exec` run by hand in the agent's own folder and Codex home writes a newer session; if
  that run fails, the agent's card reads blocked while the agent is fine (the reviewer measured it, and that the block
  outranks a working screen). The session's `source` cannot settle it: a Windows per-turn agent IS an exec run. It
  ends when the agent's own next turn completes. The reviewer found no exec session inside a Kosmos-owned Codex home
  on this Mac (17 of 46 session files were exec, all elsewhere).
- MINOR, left for its own card: the measured case, a 401, reads as a general provider block ("401 other"), not as a
  sign-in problem, so the sign-in hold and the account notice do not engage. Turning a derived reading into a sign-in
  hold needs its release proved first (a held agent takes no turn, and a turn is what ends this block).
- MINOR, left: a turn that fails within moments of a good one can be hidden by that good turn's late idle report
  (its time is when the board received it). A miss, the old behaviour, never a false block.
- NIT, fixed: the test's title said "whatever its screen shows"; it now names and asserts idle, unread and working.
  The reviewer measured that the screen still wins for a question, a usage limit, a sign-in problem, a lost
  connection and a stopped agent.
- NIT, left: the Gemini-words check in the first test does nothing until that bridge's branch lands.
- A side effect the reviewer named: with a restart on record, the first tick after the pane returns can read blocked
  where it read unknown, which ends the restart record a tick sooner. With the fix above a restart drops the failure,
  so this needs a failure newer than the restart.

## Review round 2 (blind, read only): 0 BLOCKER, 1 MAJOR, 3 MINOR, 1 NIT. "Ship: no" until the MAJOR is settled

- MAJOR, fixed: round 1's restart rule looked the session up by the card's name. The tmux session of most agents has
  another name (a `-discord` suffix or a world key; the reviewer counted 16 of 21 sessions on this Mac), so the lookup
  found nothing and a restart did not end the block: round 1's MAJOR, still there. Now by `pane.session`, as the
  file's other caller does. My tests had built a pane whose name was its session, which is why they passed.
- MINOR, fixed: on a Windows board a failed Codex agent made the sweep run tmux on the board's own thread each tick
  (no gathered list there). A Windows agent has no tmux session, so the read is skipped for it.
- MINOR, left: when one sweep's session list is missing (tmux did not answer in time), a restarted agent can read
  blocked for that one tick. It heals on the next.
- MINOR, left: the job rule can hide a live refusal when the job is rewritten and the run is NOT replaced (a model or
  account change whose restart failed; on Windows, the task file moving on enable or disable). The card then reads
  Idle, as before this branch, and the block returns at the next failed turn. The reviewer found no job rewrite on
  macOS or Linux that does not also restart.
- NIT, left: a restart in the same wall-clock second as the failure keeps the block (session times are whole
  seconds). A restart takes several seconds.
- Checked sound by the reviewer, from source: every way Kosmos replaces a Codex process on macOS and Linux renews the
  tmux session (restart, model, account and provider changes; a crashed agent); a healthy Codex agent costs nothing
  new per tick.
- Mutations: the lookup by the card's name, and tmux asked for a Windows agent, both red.

## Review round 3 (blind, read only): 0 BLOCKER, 0 MAJOR, 1 MINOR, 3 NIT. "Ship: yes"

- **The reviewer ran the real sweep end to end** (the real `status.snapshot()` through its pane, capture and session
  seams, a sandboxed store, fixture session files; no real tmux): a Codex agent in a `<name>-discord` session whose
  last turn failed reads blocked with "Its last turn failed, so it is not answering: 401 other"; a good turn does not;
  a failure in the agent's private runtime home is found; a restart ends it (with a decoy session of the bare name);
  a record newer than the failure stands; a later failed turn blocks again; a new turn ends it; nothing is written.
  That replaces "NOT run" above for the sweep itself. Still not run: a live Codex agent on a real board, and the
  gathered (async) route of the sweep, which the reviewer read from source only.
- MINOR, fixed: the sweep's call was pinned only by matching source text. `engine/status.codexrefused-sweep-9880.test.js`
  now runs the whole sweep (from the reviewer's probe): blocked, the control, the restart by session name, the end at
  a new turn, nothing written. Three mutations red (the sweep reconciling from the plain record; the lookup by the
  card's name; the sweep passing no session).
- NIT, left: "working now" and the wait's start on such a card are computed from the agent's real record, not the
  stand-in, so for up to three minutes a card can read blocked and active.
- NIT, left and said: readers of the plain record (idle retirement, `kosmos report show`) still see what the record
  holds, idle, while the card says blocked. For the other runners the block is a real record. That is the cost of
  writing nothing.
- NIT, left: in the Windows arm of one test the state assertion decides before the "tmux was not asked" one.
- Named by the reviewer, same class as the 401 item above: a 429 usage limit also reads as the general block, so the
  usage-limit hold does not engage unless the screen shows the limit.
- Fleet scan by the reviewer (read only): none of the 6 Kosmos-owned Codex homes on the fleet's Mac ends in a failed
  turn today, so no card changes when this lands there.
