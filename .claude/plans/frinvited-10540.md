# frinvited-10540: "I was invited to a project" on first run's Welcome

Card: joshualeestone/kosmos#10540 (Mona Lisa). From the outside-guest walk, 2026-12-08.

## Problem

A person who installs Kosmos only to join someone's project meets setup first, whose second screen asks for an AI
model. Joining needs no model, and nothing on setup offers a way to the join step (Escape exits, which she has no
reason to know).

## Change (web/index.html)

1. Welcome (`#fr-pane-1`) gains a quiet button under Josh's line: "I was invited to a project" (`#fr-invited`,
   styled like the setup bar's link button, min-height 44px, styled by its own id only).
2. Click: `frFinish(frInvitedJoin)`, so first run is marked seen the way every exit marks it.
3. `frInvitedJoin`: Projects tab, `openAddProject()`, then Join a project exactly as pressing that choice does:
   with Kosmos+ (`fedShow()`), join mode and focus on `#pj-join-code`; without it, `showPlusGate('join', ...)`
   and Create stays selected.

## Decisions

- Rejected: skipping setup for everyone; detecting an invitation (impossible before the code is pasted); a second
  button in the setup bar (its left slot is Back on the Mac app's second choice).
- On a "both" computer frEnd sends the person to the Kosmos+ sign-in instead of the callback; joining needs that
  sign-in anyway, so this is accepted.
- Weakest premise: that the invited person installs fresh and sees setup at all.

## Tests

`web.frinvited-10540.test.js` (5 tests); a control (frFinish swapped for a plain close, Join not selected) turns 2
red. 30 first-run and Projects test files pass (238). Design shots: ~/work/design-shots/kosmos-10540/.
