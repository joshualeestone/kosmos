---
pre_challenge: true
method: challenge-loop
branch: projnotice-10066
diff_hash: 3c6c44ca5c1a20e3741660013555a0553a338ee294238be49ee195ab9b805489
validation: pre-pr (tools/pre-pr.sh, queued-heavy) PASSED on 601eabdc94 after a rebase onto origin/main (217 commits, no conflict): 207 test files and the gates. Before the rebase: engine/projects.test.js #10066 tests, iPhone room logic 1283/1283, static set 4276/0. The full suite runs on the PR's CI.
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-05T17:08:18Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3, one blind reviewer at a time. **Converged:** yes: round 3 changed no code (its WARNINGs were a
decided decline and a symmetry check that found no defect). Every finding and its outcome follows, copied from the
plan's review record.

#### Iteration 1 (Sonnet)
- WARNING (accepted): "will not remember it after a restart" is false for a resumed session. Now "may not remember it
  after a restart" on the phone and "after a fresh start you may not have this message" in the agent's line.
- WARNING (accepted): "the person reads every post" overclaims in a room shared with another computer. Now "can read"
  in the room line and the outsider line.
- NIT (accepted): the task-join caller (sayJoinedForTask) passes the member's stored verdict too.
- NIT (declined): an unconfirmed line keeps the red line; it may have reached the agent, but the red is the safe side.
- NIT (declined): not_tried reads as not written; syncAgent never returns it today, and it errs to the honest side.


#### Iteration 2 (Opus, whole branch)
- WARNING (accepted): the grey note covered every failed write, hiding reasons the person can fix (size limit, two
  Kosmos sections, a file changed mid-write). Now grey only for the missing file (isNoInstructionsFile); any other
  reason says the agent was told in its session, gives the reason, and stays red. A Node test pins the phone's
  sentence to the one tellAgent stores.
- WARNING (declined, residual): `placed` also covers a queued line or one whose box could not be read after Enter, a
  few of which are lost (chat.js notes 6 of 55 first messages in one check). The board has no finer signal; the note
  is grey, not a claim of proof. Stated here.
- WARNING (declined): a re-add whose write fails after a leave whose write also failed would say "Your instructions do
  not list it" while an old section may. Two failures in a row; the error is an understatement of what it knows.
- NIT (accepted): a test that the Mac and Windows kosmos post hints are the same text (a mutant on one turns it red).
- NIT (accepted): the wiring test counts all four joined callers, sayJoinedForTask included.


#### Iteration 3 (Sonnet, whole branch)
- WARNING (declined, decided): the web project page still shows the no-file case as a RETRY notice ("X has no
  instructions file, and Kosmos will not create one. Give X some instructions, then try again."). Kept: it is a
  standing notice with a real fix, it never says "may not know", and the web has no record of whether the line was
  placed (the told verdict stores no delivery). The phone's line is the one-shot add result the card is about.
- WARNING (no defect): the web remove path matches the phone's removal wording.
- NIT (declined): the phone matches only the singular reason; the plural is a GROUP_BECAUSE rewrite the member
  route never returns. The new Node test pins the singular to tellAgent's stored text.
