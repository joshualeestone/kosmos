# limitfooter-5036 (kosmos#5036)

## Problem
`classify()` counts a Claude Code "You've hit your ... limit" row only when the first column-0 row within six below it is
the `✻ <Verb> for <t>` turn footer (#5029). Claude Code now puts its auto-continue row there instead:
- `⏺ Usage limit reached · continuing automatically at 3am · esc to cancel` (four fleet panes, live 2026-11-30, #9572)
- `∷ Usage limit reached · set to continue automatically at 6:04pm` (2.1.341, staged 2026-12-09)
So a capped agent read idle unless the bottom notice wrapped a `/usage-credits` onto its own line (the 08-21 marker), which
a team or credits account never prints. The card's own two strings: "team's shared budget" is gone from 2.1.341; the
credits one now reads "You're out of usage credits · resets ...".

## Staging (Splinter 12-09 16:44: make the state, do not wait for it)
The real Claude Code 2.1.341 binary, sandboxed (own HOME and CLAUDE_CONFIG_DIR, fake team credential), against a fake
API on 127.0.0.1 answering each message with a 429 and `anthropic-ratelimit-unified-*` headers. Kosmos's own classify()
read each capture: 5-hour, weekly, credits, spend limit all idle on main; the same 5-hour screen with a `✻ Cooked for`
footer swapped in read rate_limited (the control). Harness: the blank rows between the last turn and the bottom input box
were squeezed to one (a working agent's screen has history there); without that even the control read idle.

## Change
1. TURN_FOOTER also admits `^[∷⏺] Usage limit reached · (?:set to continue|continuing) automatically at `.
   vendorFooterAt is shared, so the hold timing (noteLimitRows) and the retire after reset (retireResetLimits) take the
   same rows; turnDoneAt finds no "done <clock>" in it and returns null, which is the existing no-clock path.
2. The "hit your" marker also matches `You're out of usage credits\b`, behind the same footer gate
   (HIT_YOUR_LIMIT is still found by its 'hit your' source).

## Tests (engine/limitfooter-5036.test.js)
Four staged screens and the real #9572 rows read rate_limited with the limit line as evidence; controls: the old footer
still counts, a quoted capture inside a tool result and the words in the agent's own prose do not.
Perturbations: footer reverted -> the 4 screen tests red; credits alternation reverted -> only the credits test red.

## Weakest premise
Fake headers stand in for a real team or credits account: the renderer is real, the account state is not.

## Not done (decided)
"Your usage allocation has been disabled by your admin" and "Your seat type doesn't include usage credits" are drawn on
the same path but have no reset and were not in the card; left out rather than guessed at. A follow-up if one is seen.

## Review round 1 (opus, blind): 1 blocker, 2 warnings, all taken
- BLOCKER: engine/limitreported-8877.test.js went red. Its real 11-21 Fable screen has the ⏺ auto-continue row, so it
  now reads rate_limited, and the #8877 at-limit rescue only looked at a BLOCKED card with limitReported. Decided: keep
  the corrected reading (#5805's own comment says the screen should win under that report) and carry the field:
  reconcileReport's rate_limited return sets limitReported under providerLimitReport, and stoppedAtLimit accepts
  blocked or rate_limited. The test's state control now expects rate_limited; its rescue assertions are unchanged and
  pass. Rejected: editing only the test (the rescue would silently stop).
- WARNING: ⏺ is also the reply bullet, so prose beginning with the row's words could forge the footer. The row is now
  matched to its end (AUTO_CONTINUE_ROW).
- WARNING: a limit that auto-continued and is working again read rate_limited. limitMarkersFor now drops an
  auto-continue limit with a ✻ turn footer or a live spinner below it.
- NIT taken as a note: noteLimitRows' new-limit-vs-redraw key compares footer text, and the auto-continue row repeats
  for the same reset clock. It bites only if the old row is still in the 25-row tail when a new limit prints.
Perturbations: anchor off -> the constructed anchor test red (the resumed rule covers every observed prose screen,
so the anchor is a second layer); resumed rule off -> 2 red; limitReported field off -> 4 #8877 tests red; rescue
state off -> 3 #8877 tests red.

## Review round 2 (sonnet, whole branch): no blocker or warning
- Taken: the resumed rule counted "✻ Waiting for N background agents" as a finished turn; now only "✻ <Verb> for <t>"
  (excluding Waiting) or a live spinner ends an auto-continue limit. Test added; my first regex let "Waiting for 1"
  through and that test caught it.
- Not taken: wrap of the row on a narrow pane (Kosmos captures with -J, which joins wrapped rows).

## Review round 3 (opus, whole branch): 1 warning, 5 nits
- WARNING taken: ● accepted beside ⏺ ∷ (the message dot off macOS; the file pairs them elsewhere). Test added.
- NITs taken: false comment about "/usage-credits" wrapping (the marker is unanchored); 6:02 -> 6:04 in a comment;
  reset widened to {1,48}.
- Not taken: committing the four real 11-30 captures from another agent's notes as fixtures (another agent's screens;
  the reviewer ran them: all four read rate_limited on HEAD, with and without their /usage-credits rows, and idle on
  main without them). noteLimitRows' same-clock redraw stays the named limitation.
- Validation: 84 limit-related test files, 2178 tests, 0 fail, EXIT=0 (on 9003174, before the round-2 regex).
