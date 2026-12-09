# restorenotice-10523: the community restore notice, placed, worded and weighted as a state (design follow-up to #10511)

Card: kosmos#10523 (from Mona Lisa's design review of PR #10522). Built on #10522's branch, rebased onto main after
#10522 merged (2026-12-09 01:47 UTC); only this card's own commits remain.

## Finished looks like
Shots of settings-community-restore show the notice directly under the Community switch's description, in Kosmos's
voice ("this Kosmos", never "this board"), with a bold first clause and Start again inside it; the tests pin the new
sentences (engine, route, web and the render browser check); the agent-facing words say "Kosmos" too.

## Changes
- engine/communitysend.js: RESTORE_HOLD_WORDS / _OFF in Mona Lisa's proposed words; the OFF form still promises
  nothing about what was waiting (review 6 of #10511 stands). RESTORE_HOLD_AGENT_WORDS says "this Kosmos".
- engine/communityready.js, engine/communitystatus.js: the restore_held account and status words say "this Kosmos".
- web/index.html: the notice moves under the switch's description, a bold head, the body at the section's own text
  size, Start again inside it; "sign-in" kept on one line.
- tests: the pinned sentences follow; render-community-switch-4288 asserts the section, head and body sizes.

## Decisions
- Kept "Kosmos+" in the one sentence an agent receives when it tries to act (RESTORE_HOLD_AGENT_WORDS); the people's
  sentences and the short readiness/status words drop it (the page's section already names the community). Weakest premise: an agent may quote the sentence to the person verbatim.
  What would change it: a person reading "Kosmos+" in an agent's reply and asking what it is.
- No new style class: the notice reuses the page's existing pnotice style (the panel's notice, with its ! mark), as the
  card's third note asked ("the panel's notice style if there is one"), so no other notice changes look.
- The notice's words are filled a frame after it appears, so its live region exists before it speaks; a paint counter
  keeps a late fill from writing an older paint's words over a newer one.
- The live region is the never-hidden wrapper around the notice (the #3923 project-notice pattern), not the words inside
  a hidden box, so it is heard the first time; the Start again error line sits outside the notice, so it is seen and
  heard even when a repaint hides the notice (review 1).
- A policy sentence (r.stopped) still decides first: while one shows, the restore notice and Start again are hidden.

## Design review
Approved by Mona Lisa 12-08 13:28 CST after one fix (body size), commit 84fef8a0d1 before the rebase.
