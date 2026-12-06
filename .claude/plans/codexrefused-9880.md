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
