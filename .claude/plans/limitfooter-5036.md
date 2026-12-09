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
