# refusedany-9880, slice 1: a Grok turn that ends on a provider error is not an idle

Card: kosmos#9880. This slice is Grok only. The card stays open for the other runners and for the new-conversation offer.

## The problem

`bin/grok-report-bridge.js` mapped grok's `StopFailure` event (a turn that ended on an API error) to `idle`. So a Grok
agent whose provider refuses every turn reads Idle on its card, and nobody is told. That is the shape of the second
report on the card.

## The change

`StopFailure` now reports the automatic provider block Claude Code's StopFailure hook already writes:
`blocked`, on `provider api (api_error)`, owner `provider`, `auto: true`, with the words
"Its last turn failed, so it is not answering" and grok's own reason after a colon when it gives one
(one line, at most 300 characters).

Nothing on the board changes. The board already knows this report: an automatic working does not clear it, a second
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
2. **The kind is `api_error`, and grok's reason goes in the words only.** `api_error` is on the list of kinds the next
   completed turn clears. Putting grok's own reason in the `on` field would make a block that nothing clears whenever
   grok names a reason the list does not have.
3. **No "Start a new conversation" for Grok here.** Telling a refused conversation from a bad minute needs grok's real
   error text, which nobody has captured. The card keeps that part.

## Not measured

- **The event itself.** `StopFailure` and its `reason` field are from grok's hooks documentation. No Grok account is
  signed in on the computer this was built on, so no failed turn was induced. If grok sends no `StopFailure` on a
  refused turn, this change does nothing and the card is no worse than before.
- **What `reason` holds** on a real refusal (a word like `api_error`, or the provider's sentence).

## Residuals, stated

- `StopCancelled` (an interrupted turn) still reports idle, and that idle clears a standing failed-turn block though
  an interrupt proves nothing about the provider. The next failed turn puts the block back.
- A failed-turn block that lands over an agent's own wait on a person keeps the block after a good turn (the #6209
  review 7 residual, unchanged, the same as for Claude).

## Tests

- `engine/groksettings.test.js`: the mapping, the words, the cut reason, the body, and what the hook itself posts.
- `engine/selfreport.autoclear-2456.test.js`: on the board's own record, the failed turn blocks, the next message's
  start does not clear it, a second failure keeps it, a completed turn clears it.
- `grok-report-bridge.test.js`: the hook run as a process posts the block.
- Mutations run, each red: the event back to idle; an unknown kind in `on`; the hook not passing `on` and owner.
