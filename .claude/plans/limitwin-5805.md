# limitwin-5805: a Windows agent out of usage reads rate_limited, with its reset, and its messages are held (#5805)

Splinter 10-19 08:14: the board half, after a Windows box went silent for 17 hours on one shared account's weekly
limit while every message was counted delivered and nothing on the board said why. The Mac half shipped in 0.7.43
(engine/limitqueue.js, "Looks like a usage limit until", the limit holds); none of it reached Windows.

## Why Windows never showed it (traced, file:line on origin/main 513adb090)
A Windows card's state comes from the agent's stream-json events (engine/win32streamstate.js), and only the event's
`type` was kept: busy or idle. `rate_limit_event` was pinned as saying nothing. So the win32 branch of status.classify
never returned rate_limited, claudeLimitUntilIso returned null, and every hold (chat.limitHeldVerdict, needing a
rate_limited card) passed: messages went through win32channel.say and were counted PLACED.

## The event's shape (read from the installed Claude Code 2.1.303's own schema, not guessed)
`{type:"rate_limit_event", rate_limit_info:{status: allowed|allowed_warning|rejected, resetsAt: int (epoch seconds),
rateLimitType: five_hour|seven_day|seven_day_opus|seven_day_sonnet|seven_day_overage_included|overage, ...}}`.

## Change
- engine/win32streamstate.js: the publisher keeps a `limit {until, kind[, line]}` on a rejected event; an allowed or
  warning event, or a turn that ends without an error, clears it; a refused turn's own `result` sentence rides along
  (one line, capped at 300). A transition is now the state token AND the limit, so a refusal while idle is written.
  `stateFor` returns `limit <until|-> <kind|->[ <line>]` while the reset is ahead (or none was given); past it, the
  plain state comes back. resetsAt above 1e12 is taken as milliseconds.
- engine/status.js: the win32 branch maps that token to rate_limited / scraped (exactly the Mac's reading, so the card
  says "Looks like a usage limit until <time>" and the existing holds apply), evidence the turn's sentence or a plain
  one; claudeLimitUntilIso uses the reset the stream gave when the reading carries one.
- Nothing else: no new control, no new wording on the page. The holds (chat.limitHeldVerdict, accountHeldVerdict)
  and the sender's "held: <agent> is out of usage until <time>" line are the Mac's, unchanged.

## Test
engine/win32limit-5805.test.js (win32 in the name, so tools/windows-tests.js selects it for the real Windows runner;
checked: selectFiles picks it): the real publisher, a real state file, the real capture and status.snapshot(), the
real holds. A rejected event plus a failed turn reads rate_limited with the event's reset as limitUntil and the
turn's sentence as evidence, and limitHeldVerdict and accountHeldVerdict hold; an allowed event or a successful turn
clears it; CONTROL allowed and warning events alone read idle and hold nothing; a past reset reads idle; a refusal
with no reset reads rate_limited with no until and is not held (as a dateless Mac line); a reset in ms reads right.
Mutant: with the fix reverted, the four limit arms fail; the control and past-reset arms pass, as they should.
Neighbours (win32streamstate, win32capture, the Mac limit tests, accountproblem): 161/161.

## Review 1 (fixed)
- An account on its extra usage gets `rejected` with isUsingOverage (Claude Code's own builder): that is room, not a
  refusal, or a working agent would read capped and have its messages held for days.
- A turn that never reached the model (a local command's result) no longer clears the limit: Claude Code sends no new
  rate_limit_event for the same refusal, so that would bring back the 17-hour silence inside one process. Cleared only
  by an allowed/warning event or a turn with an assistant message that ended without an error.
- chat.limitHeldVerdict uses a Windows card's limitUntil first, so the hold and the card agree on the reset.
- Only the first error sentence after the refusal is kept as its evidence.
Each has an arm, and each arm fails on its own mutant (overage check removed; clear on any result; overwrite the
line; the sentence's date first).

## Not done (the device half, parked as the card says)
A real capped account on the Windows box. The fixture follows Claude Code's schema; a real capture is still the test
of the exact `result` sentence.

## Weakest premise
That a capped Windows session emits a rejected rate_limit_event at all in headless stream-json mode (the schema says
the event carries status rejected for a refused request, and the box measured rate_limit_event arriving mid-turn, but
a real capped stream has not been captured). If it does not, the card still reads idle, as today: no regression.
