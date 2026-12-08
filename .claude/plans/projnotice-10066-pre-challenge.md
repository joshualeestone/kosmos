---
pre_challenge: true
method: challenge-loop
branch: projnotice-10066
diff_hash: f15876bdfbf5ea7deb75c2b83a7ab5c7a65c1b87e0ddbe2fa543b053a71e42d8
validation: pre-pr (tools/pre-pr.sh, queued-heavy) PASSED on 3de0160644 after the rebase of 2026-12-07 onto origin/main (one conflict resolved by hand, see round 4): 209 test files and the gates. node --test engine/projects.test.js: 171 pass, 0 fail, 1 skipped.
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-08T00:47:54Z
iterations: 8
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

#### Iteration 4 (Sonnet, 2026-12-07, after a rebase with a hand-resolved conflict)

The rebase onto main conflicted once, in engine/projects.js blockBody, the same hunk in two commits: main had added
a file line under the "Post to the room" line (kosmos#10277). Resolved by hand: the branch's wording for the post
line, main's file line kept directly under it.

- Resolved hunk: well-formed, main's file line and projectPostKey kept, the branch's final wording. MEASURED.
- No copy of the old wording left by main since; main's newer tests still match the outsider sentence. MEASURED.
- No new caller or changed signature on main for anything the branch changes. MEASURED.
- WARNING (reasoned): the join line treats not_tried as "not listed". See round 5: measured, and declined.
- NIT (declined): the "would wake no agent" pre-check keeps its text; it is about waking an agent.
- NIT (declined): the web member rows are unchanged; the card is the phone's line.
- Verdict: mergeable as it stands.

#### Iteration 5 (Opus, 2026-12-07, on a one-line change made for round 4's warning, then dropped)

I changed the condition so not_tried kept the section pointer. The reviewer measured the callers: not_tried
reaches the join line only when the task's sync THREW, where the section is most likely absent and the HTTP answer
already says could_not. So the change moved the unknown case from the cheaper error (one redundant project show)
to the dearer one (pointed at a section that is not there, with no command). The commit was dropped; the branch is
the head round 4 reviewed. No line changed after round 4.

#### Iteration 6 (Opus, 2026-12-08, after the replay onto main with a hand-resolved conflict in engine/projects.js)
- [WARNING] install/kosmos, tools/windows/kosmos-cli.js: the `kosmos post --check` answer kept the old "To reach someone" hint beside the new one. FIXED: one sentence in both, both tests pin it.
- [WARNING] engine/projects.js, server.js: the line for a REMOVED project claimed the instructions no longer list it whatever the write did. FIXED: follows the verdict, the caller passes it, assertions with controls.
- [WARNING] the per-project room line is outside the rules that trigger a re-read, so running agents keep the old reading until their next start. STATED in the plan, not changed.
- [NIT] stale comment in engine/messages.js: FIXED. Other NITs noted in the plan.

#### Iteration 7 (Sonnet, 2026-12-08, whole branch)
- [WARNING] server.js sayJoinedForTask: describe()'s filled-in not_tried verdict read as a failed write. FIXED: not_tried reads as no verdict; test with a control that can fail.
- [NIT] the wiring test is a source-text match; [NIT] a comment: FIXED the comment.

#### Iteration 8 (Opus, 2026-12-08, whole branch, last round)
- [BLOCKER] none. [WARNING] none.
- [NIT] the plan contradicted the code on not_tried: FIXED in the plan (plan only). [NIT] the phone's removal warning for an agent with no file, older than this branch: left, noted in the plan.
