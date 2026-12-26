# feedbackdigest-11881: the daily feedback ask carries the agent's held community nudges (kosmos#11881)

## Why
On 0.8.77 an agent was woken three times by Kosmos on a quiet day. #10642's nudge digest gathers community kinds
(replies, post, post-task) into one turn after an hour, but the daily feedback ask (engine/feedbacknudge.js, 17:00 on)
is a separate turn, so an agent with both due inside the hour takes two.

## Change
- engine/nudgedigest.js: `carryFor(session, wanted)` returns the kinds held for that agent that `wanted` answers true for
  now, with the digest's line worded as the second half of another message (`digestText(kinds, { also: true })`).
  `carried(session, kinds)` takes them out of the queue. Nothing is carried with the brake on, from an unreadable
  queue, or while a digest pass is delivering (`inFlight`).
- engine/feedbacknudge.js: when an agent is about to be asked, its carried text rides after the feedback text in the
  same delivery; the kinds leave the queue only when that delivery counts as placed or unconfirmed. A throw (it may
  have reached nothing), or a refused, held, busy, quiet or capped ask, leaves them for the digest. Carried kinds take
  no slot of the hourly nudge log: they add no turn, and the digest turn they replace would have taken one. The result
  names what was carried.
- server.js: the pass's typing-time reading moved into `nudgeDigestWanted()`, shared by the pass and the carry. The
  carry is wired under the digest's gates: not while a pass runs, and only with the Prompter's nudges on.

## Rejected
A fourth digest kind for the feedback ask: the digest answers "placed" at once, so a later digest failure would lose
the day's report with nobody else asked; it would hold the ask an hour; and the digest stores no words, while the
feedback text carries the report's privacy rules.

## Checks
- engine/feedbackcarry-11881.test.js (14): done-when (one turn carrying both), controls (nothing held, another agent's
  kinds), unreached asks keep the kinds, unconfirmed counts as reached, a throw keeps the kinds, only `true` kinds
  carried, a refused first agent keeps its own, expired kinds left for the pass, brake / unreadable / unwired, no
  carry during a pass, wiring and log pins. Passes with the clock shifted days ahead.
- engine/nudgedigest-10642.test.js source pin follows the moved gates.
- Mutants: no inFlight, carried before reaching, text not carried, stale carried, no running check: each turns it red.
