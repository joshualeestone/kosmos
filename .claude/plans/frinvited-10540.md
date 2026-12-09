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

`web.frinvited-10540.test.js` (8 tests); a control (frFinish swapped for a plain close, Join not selected) turns 2
red. 30 first-run and Projects test files pass (238). Design shots: ~/work/design-shots/kosmos-10540/.

## Review iteration 1 (decisions)
- The Join choice and the link share one function, pjEnterJoin, so the Kosmos+ check cannot drift between them; a test
  asserts both call it and that the Join gate opens in one place.
- Known gap, not fixed here: a guest without Kosmos+ lands on the Kosmos+ prompt; after signing in from Settings
  nothing brings them back to Join a project. Rejected for this branch: a return path from Settings' Kosmos+ section,
  which belongs with the sign-in flow (#10537 touches the same prompt). Proposed on the card as a follow-up.
- The link also shows on a re-run from Settings and on a work Kosmos. Kept: on a re-run it ends a run the person
  reopened, the same as Escape; on a work Kosmos a person invited to an outside project still needs this way in.
- The words "I was invited to a project" are my proposed wording; the screen's header says so, for Josh to confirm.
- Review iteration 2: the sign-in gap is now on the card (kosmos#10540 comment), and 17 browser checks ran green on this
  Mac at 599a85a70f (render-first-run, click-first-run, contrast, render-fed-plus-gate and every check CI selects for a
  reason other than the showTab token; CI's own selection is 118, 103 of them for showTab alone).
- Review iteration 3: on a "both" computer the link ends at the Kosmos+ sign-in (frEnd, Josh's #4356 ruling that the
  sign-in is the last step); kept, since joining needs it, and now pinned by a test. Without Kosmos+, closing the
  prompt leaves the Create form showing (the same as pressing Join); the PR says so as the main case's known outcome,
  with the way back after sign-in proposed on the card. First-visit tips are not suppressed after this landing; they
  never take focus, left as they are.
- Review iteration 5: could the link read Kosmos+ before the first status tick stamps data-fed-ui? Kept as is: the first
  tick() starts at script load (web/index.html, the top-level tick() call), before firstRunBoot shows the Welcome
  screen, and frInvitedJoin runs only after frFinish's POST round trip; an unknown stamp fails safe to the Kosmos+
  prompt, from which a member can still sign in. What would change my mind: a measured case of the prompt showing to a
  member on this path. The way back to Join after sign-in is NOT built (it is not in #10537 either): it needs a
  hook at the moment sign-in succeeds plus a wait for the next status poll, more than any of these cards asks. It stays
  the follow-up proposed on the #10540 card.
- Final validation: the two browser-check gates asked for trailers (no docs/browser-checks/ file changed). They name the
  17-check run at 599a85a70f; render-membertold-8938 and render-pjadd-back-2850 were in it and passed.
