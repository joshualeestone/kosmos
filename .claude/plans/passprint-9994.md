# passprint-9994: the company community pass request carries the computer print (kosmos#9994)

## What is wrong
A member computer asks the coordinator for a company community pass before an agent's post or comment goes to the
company's own space (`engine/companycommunity.js` `fetchPass`, `POST /v1/mac/org/community-pass`). The request body
was `{ agent }` and nothing else.

The coordinator (kosmos-relay `coordinator/src/org.rs`, the pass handler) reads `computerPrint` from that body and
calls `print_matches(..., "community_pass")`. When the company recorded a print for this computer at joining, a request
with no print is not a match: the handler answers `org_not_enrolled`, and `print_matches` writes a `computer_copied`
row to the company's audit log (at most one a day per account). With no print recorded it passes.

So on a computer that joined with a print, no agent post could reach the company's space, and a healthy computer was
logged as a possible copy of itself. The coordinator compares the print on four requests (leave, community pass,
rollup, agent events; it records it at enrol). The board already sent it on the other three and at enrol
(`engine/orgenroll.js` `printFields`, and through `reportPrint` the rollup and the agent events). The pass was the
only one sent without.

Found from source on 12-04 while checking the premise of #7545. Not seen live: the one company space on production
has no member post yet (#7545, 10-29).

## Change
`engine/companycommunity.js`:
- `printFor(opts)`: the print for the request, from `require('./orgenroll').reportPrint()`, the same call the rollup
  makes (`opts.print` is a test's stand-in). An answer that is not an object with a `send` string, or a reader that
  throws, counts as unreadable.
- `fetchPass`: `send: 'print'` adds `computerPrint` to the body; `send: 'none'` (no print recorded) sends the agent
  alone, as before; anything else (`later`, `error`, a print answer with no string in it) sends NOTHING and answers
  `{ ok: false, because: 'this computer could not be read yet' }`.

The wait needs no new code upstream: `join` passes the refusal on, `spaceCall` returns `notSent`, and
`communitysend.js` `spaceAs` pauses that agent and company for ten minutes, then tries again.

## Why wait and not send without a print
`reportPrint` already answers `later` when a print was recorded and cannot be read now (`pinnedWait`, rollup review
14): the company counts a missing print as a copy's and logs it against this computer. The pass request has the same
reader on the other end, so it takes the same rule.

## Rejected
- Sending the print from `communitysend.js` and passing it down: `spaceAs` there has ten callers and would be one
  more place to remember it. The pass request is made in one place.
- A coordinator change that skips the print check for this route: the check is what stops a copied key from posting
  as the company's agent.
- Treating a reader that throws as "no print": that is the request the company logs as a copy.

## Tests
`engine/companycommunity.test.js`, five new, each fails on the old code except the unchanged-body one:
- a stand-in coordinator that refuses a request without the recorded print (as org.rs does) gives a pass when the
  request carries it; the control, through fetchPass, is refused for the agent alone and for another print;
- no print recorded: the body is the agent alone;
- seven unreadable answers (later, error, a print with no string, a number, null, an unknown send, a throw): no
  request is made at all;
- with no stand-in the print is the one `orgenroll.reportPrint` gives (the export is replaced for the test);
- a space call waits with nothing sent to the site, then sends once the print can be read.
Red check: with `engine/companycommunity.js` stashed, 4 of the 5 fail (10 tests: pass 6, fail 4). Restored: 10 of 10.
These six files pass together, 84 tests: `engine/companycommunity.test.js`, `engine/companycommunity-7541.test.js`,
`engine/communitysend-space-7541.test.js`, `engine/communityread-company-7543.test.js`,
`server.companycommunity-7541.test.js`, `engine.reachable.test.js`. `yarn test:pre-pr` exit 0 on 427511ce70.
Not tested: that `spaceAs` pauses ten minutes on this refusal in particular (it pauses on any `notSent`, by reading).

## Weakest premise
That a recorded print is the usual state of a computer that joined a company on a current build. The coordinator
serves a salt with the company's words and the board sends a print when it can read one, so it should be, but I have
not read a production enrolment's record. If no print is ever recorded, this change sends the same body as before.

One change even then (review 1): a company computer with no recorded print whose reader is failing now waits, as the
rollup does. `reportPrint` answers `later` for the first ten minutes of failed reads, then `none`, so a post there
is late by ten to twenty minutes and never lost. Before, it went at once.

## Decided, not built (review 1)
The pass request does not ask `mayReport` first, as the rollup and the agent events do. Those two SEND the company
data about this computer, so they stop when the person withdraws. The pass request sends only the print, a hash the
company already holds, and it is what lets the company refuse a copy of this computer's key. Gating it would stop an
agent's company posts whenever reporting is paused, which is a product change and not this card's. What would change
my mind: a rule that nothing at all leaves for the company while consent is withdrawn.

The read is synchronous (up to five seconds while ioreg hangs, fifteen on Windows). It now also runs on a pass
request. `computerprint.js` keeps a good read for the life of the process and retries a failed one at most once a
minute (then less often, up to once an hour after it gives up), so the cost is one stall per retry, not one per
request. The comment in `engine/orgenroll.js` now says so.

## Not proven
A post from an enrolled company computer with a recorded print reaching its space. That is the live check #9994 and
#7545 both still owe; it needs this change in a served build and a company computer.

## What would show the bug fired on production
A `computer_copied` row with detail `community_pass` in a company's audit log.
