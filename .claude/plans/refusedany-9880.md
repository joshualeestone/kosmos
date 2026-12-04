# refusedany-9880, slice 1: a Grok turn that ends on a provider error is not an idle

Card: kosmos#9880. This slice is Grok only. The card stays open for the other runners and for the new-conversation offer.

## The problem

`bin/grok-report-bridge.js` mapped grok's `StopFailure` event (a turn that ended on an API error) to `idle`. So a Grok
agent whose provider refuses every turn reads Idle on its card, and nobody is told. That is the shape of the second
report on the card.

## The change

`StopFailure` now reports the automatic provider block Claude Code's StopFailure hook already writes:
`blocked`, on `provider api (api_error)`, owner `provider`, `auto: true`, with the words
"Its last turn failed, so it is not answering" and grok's short code after a colon when it gives one.

No board code changes. The board already knows this report: an automatic working does not clear it, a second
failure keeps it, and the next turn that completes (grok's `Stop`, an automatic idle) clears it (selfreport, #6209).

## Calls I made

1. **One failed turn is enough, not two.** The Muse front counts two in a row because it runs the turns itself and
   can count. This bridge is one short process per event with no memory. Claude Code agents already block on one
   failed turn and clear on the next good one, so Grok now reads the same as Claude. Rejected: a counter file beside
   the bridge (state to keep right across restarts, for a difference of one turn).
   *Weakest premise:* a single passing provider error now shows a Grok agent as blocked until its next turn
   completes. On Claude that same rule once left an agent blocked for six days (#6209) before the clearing rule
   existed; the clearing rule is what makes it safe here, and the test holds it on the board's own record.
   *What would change my mind:* reports of Grok agents flapping to blocked on errors that mean nothing.
2. **The kind is `api_error`, and grok's own words go in the words only.** `api_error` is on the list of kinds the next
   completed turn clears. Putting grok's own reason in the `on` field would make a block that nothing clears whenever
   grok names a reason the list does not have.
3. **No "Start a new conversation" for Grok here.** Telling a refused conversation from a bad minute needs grok's real
   error text, which nobody has captured. The card keeps that part.
4. **The card gets grok's short code, never the provider's sentence (review 2).** I first printed `errorDetails`.
   The reviewer found nothing on the board masks a report's words, that Claude's own failed-turn hook prints only a
   short kind, and that the status code deliberately keeps a provider's raw error off the card. A provider's
   sentence can carry an account id, a URL or part of a key. So only `error` (or `reason`) is printed, and only when
   it matches a plain lower-case code; anything else prints nothing.
   Rejected: the sentence passed through a mask (a mask finds the shapes it knows).
   *Weakest premise:* the code alone is enough to act on. `invalid_request` says less than "Incorrect API key".
   *What would change my mind:* the person wanting the provider's own words on the card; then mask and strip
   control characters, as one change for every runner (the Muse front already prints raw words, noted on the card).

## Measured (2026-12-04, grok 1.0.77, after review 1)

One headless turn (`grok -p`) in a scratch `GROK_HOME` holding only a spy hook file, with a made-up API key, so the
provider refuses the turn. No signed-in account was used or touched. The spy recorded, in order: `SessionStart`,
`UserPromptSubmit`, `Notification` (type `agent_error`), **`StopFailure`**, `SessionEnd`, `Stop` (reason `shutdown`).

- **`StopFailure` fires on a refused turn.** So the mapping does something.
- **It carries no `reason`.** Its fields are `error` (a short code, here `invalid_request`), `errorDetails` (the
  sentence, here `API error (status 400 Bad Request): invalid-argument: Incorrect API key provided. ...`) and
  `lastAssistantMessage`. The hooks doc names `reason`; my first version read only that and would have shown the
  card with no reason at all. The bridge now reads `error`, then `reason`, and prints it only when it is a plain
  lower-case code (call 4); a test pins the measured shape, and goes red against the first version.
- **The record of it.** My spy file was emptied by my own later attempt, so the payloads are not on disk. What I
  read from it before that, field by field: `hook_event_name: "StopFailure"`, `hookEventName: "stop_failure"`,
  `error: "invalid_request"`, `errorDetails: "API error (status 400 Bad Request): invalid-argument: Incorrect API
  key provided. You can obtain an API key from https://console.x.ai."`, `lastAssistantMessage: "Turn failed: API
  error ..."`, `promptId`, `permissionMode`, `transcriptPath`, and no `reason`. The event order and that hooks ran
  are still in grok's own session files; the field names rest on what I read.

## Not measured

- **Windows (review 2).** There every message is its own headless grok process (`engine/win32keyed.js`), which is
  the shape I measured: the `Stop` (reason `shutdown`) that follows as the process exits reports idle, and an
  automatic idle clears this block. So on Windows the card most likely flashes Blocked and ends Idle, as before this
  change. Not changed: whether a good headless turn sends any other `Stop` is unmeasured, and dropping the only one
  would leave an agent reading Working for good. No worse than today; no better there either.
- **An interactive pane**, which is how Kosmos runs a Grok agent on a Mac or Linux. In the headless run a `Stop` (reason `shutdown`)
  came after `SessionEnd` as the process exited. If a live pane also sends a `Stop` after a failed turn, that idle
  would clear the block at once and the card would flash Blocked and read Idle again. This is the thing to watch.
- **A signed-in account that is refused** (a model the account cannot use, a conversation the provider refuses).
  Kosmos's record lists a Grok subscription sign-in on the computer this was built on; I did not use it. (An earlier
  version of this file said no Grok account is signed in here. That was wrong: I had not looked.)
- I tried the interactive case once with the same made-up key in a scratch tmux session: grok 1.0.77 ignored the key
  and showed its browser sign-in screen instead of a prompt. I closed it at once; nothing was approved and no
  credential was written. So the interactive case needs a real signed-in pane, which I do not start.

## Residuals, stated

- `StopCancelled` (an interrupted turn) still reports idle, and that idle clears a standing failed-turn block though
  an interrupt proves nothing about the provider. The next failed turn puts the block back.
- A failed-turn block that lands over an agent's own wait on a person replaces that question on the card, and keeps
  the block after a good turn until the agent reports again (the #6209 review 7 residual, the same as for Claude).
  Before this change Grok's idle could not take a person's question off the card; now a failed turn can.

## What a Grok agent now shares with a Claude agent in this state (review 1, all minor, none changed)

The board's rules for a standing automatic provider block were written for Claude and name no runner, so a Grok agent
with a failed turn now gets them too. Read by the reviewer in the code, not run:

- Room posts held while the failed turn worked are not flushed at its end (the flush is on idle only). They go with
  the next completed turn or the next typed arrival.
- Unaddressed room posts are typed into the agent instead of held while the block stands, so each can start another
  failing turn while the provider refuses.
- A failed turn does not end a turn for the repeating-tool-failure count.
- No phone push, no restart, no nudge, no usage-limit or sign-in hold, and nothing withholds a message from the
  agent: the reviewer traced each of those and none keys on this block.

## Review

Round 1: nothing above minor. Taken: two stale comments in the bridge, and this section. Not taken: a test of the
route's own mapping of `text` to the report's words (read as correct, not pinned for this body), and tests of the two
residuals above.

Round 2 (after the measurement): two MAJOR, both taken. The recorded payloads were gone from disk (my own later
attempt emptied the file), so the measured shape was not checkable by anyone else: written out above, with what
still is on disk. And the measured order means the block clears itself where every turn is a headless process
(Windows): said above, not changed. Also taken: the provider's sentence is no longer printed (call 4), which closes
the control-character and long-text points with it.

Round 3: one MAJOR, taken. A `Stop` whose last words are grok's own failure line ("Turn failed: " and the provider's
sentence) was mapped to an idle with those words: the sentence call 4 keeps off the card was printed after all, and
the block was cleared a moment after it was set. Such a `Stop` is now the same block, with no code (that event's
`reason` says why the process stopped, not why the turn failed). Whether the `Stop` that follows a failure really
carries those words is NOT measured: the measured `StopFailure` did, and the record of the `Stop` is gone. If it
does, the Windows card now stays Blocked after a refused turn instead of flashing; if it does not, nothing changed.
What this costs: an agent whose real answer begins with exactly "Turn failed: " reads as blocked until its next
turn. Also taken: a test value shaped like a code in `errorDetails`, the read order when both fields are codes, and
an assertion that could not fail was replaced by ones on the `Stop` path.

Round 4: one MAJOR (reasoned), decided and stated, not "fixed". The board keeps the newest automatic block, so where
a `Stop` with the failure line follows the `StopFailure`, the second block replaces the first and the card loses the
short code ("invalid_request") while keeping the state. The other choice was to drop that `Stop`: the code would
stay, and a failure line arriving with no `StopFailure` before it would read as Working for good. I kept the block:
a right state without its detail is better than a wrong state. What would change my mind: a measurement showing the
`Stop` after a failure always follows a `StopFailure`, on every grok that Kosmos supports. Taken from the same
round: the line is matched through leading white space and without the space after the colon (each miss printed the
sentence); an empty camelCase last-words field no longer hides the snake_case one. Still open, in the unsafe
direction: text before the line, another capitalisation, a grok that words the line differently. Each of those
prints the sentence as an idle, as before round 3. Also from round 4: after a failed headless turn the idle that
used to follow no longer arrives, so the room-post flush and the turn-end count that key on it wait for the next
prompt; and a `StopCancelled` or a later `Stop` that repeats the failure line as its last words keeps the block,
which is unmeasured either way. The loop stops here by my call, at four rounds: the round 4 changes are a pattern
and a fallback, each with a mutation that fails.

Stated, not changed (round 3): every failed turn is filed as `api_error`, a kind the next completed turn clears.
The measured case, a wrong key, is one a person must fix, and Claude's own hook keeps that kind blocked. Here a turn
the person interrupts (`StopCancelled`) or any later good `Stop` clears it, and the next refused turn sets it again.
And any `StopFailure` is read as the provider's: that grok fires it only for provider errors rests on its doc and
one sample.

## Tests

- `engine/groksettings.test.js`: the mapping, the words, the cut reason, the body, and what the hook itself posts.
- `engine/selfreport.autoclear-2456.test.js`: on the board's own record, the failed turn blocks, the next message's
  start does not clear it, a second failure keeps it, a completed turn clears it.
- `grok-report-bridge.test.js`: the hook run as a process posts the block.
- Mutations run, each red: the event back to idle; an unknown kind in `on`; the hook not passing `on` and owner;
  the reason read only from `reason` (the first version); the sentence printed again; any string passed as a code.
  Round 3, run by `mut9880.py` against `engine/groksettings.test.js`, each exit 1 with one failing test: the
  failure-line arm removed; `errorDetails` read as a third field; `reason` read before `error`. Round 4 added, each
  red: the line matched anywhere (same case); no leading white space allowed; the space after the colon required;
  an empty camelCase field hiding the snake_case one.
