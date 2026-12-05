---
pre_challenge: true
method: challenge-loop
branch: adminkey3-7892
diff_hash: d6f26472cfdd09bd20bd2dcbd627543d4bedaec542112920733db4304a43646f
validation: pre-pr (tools/pre-pr.sh, queued-heavy) after a rebase onto origin/main (217 commits, no conflict, slices 1 and 2 already merged): every guard and test file passed; its only reds were the two browser-check gates, now green on 7e2ab85d77 with trailers whose reasons the plan records. The full suite runs on the PR's CI.
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-05T17:19:04Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5, one blind reviewer at a time. **Converged:** yes: round 5 found no issues (one NIT declined).
Every finding and its outcome follows, copied from the plan's review record.

#### Iteration 1 (Sonnet, blind): no BLOCKER; two WARNINGs, two NITs
- WARNING (accepted): make() reads the kept record before the helper, so a hand-made POST could get the plain
  otherOrg/unreadable line. The make refusal is wrapped too; a route test covers both (a mutant turns it red).
- WARNING (accepted, as a pin): the route tests cannot reach the helper-present arm (faking one writes a binary into
  the checkout). A source pin requires three withoutMake sends, one helperPath() call, and no plain SAY send.
- NIT (accepted): the route reads the helper once (canMake), so the offer and the lines cannot disagree.
- NIT (accepted): a route test for a pressed Make with another company's key or a damaged record.

#### Iteration 2 (Opus, blind, whole branch): no BLOCKER; two WARNINGs, two NITs
- WARNING (accepted): nothing checked the route on a build WITH a helper. A route test stubs enrolsign.helperPath and
  gets the plain lines, with a no-helper control; a mutant hard-coding `false` on the GET turns it red.
- WARNING (declined, residual for the next slice): after a set-aside the page reads again, gets no offer and no error,
  and hides the box, so the no-make line goes with it. That is slice 2's page behaviour (review 4: once a read lands
  the state decides); keeping a press's line past a read is page work of its own.
- NIT (accepted): "until it is updated" is untrue where an update never adds kosmos-se (Linux, Windows, a checkout).
  Now "This Kosmos cannot make admin keys."
- NIT (declined): the premise test fails loudly on a checkout with a hand-built bin/kosmos-se, never falsely passes.

#### Iteration 3 (Sonnet, blind, whole branch): no BLOCKER; one WARNING, four NITs; no code change (converged)
- WARNING (declined again, residual): the set-aside line goes when the next read hides the box. On a build with no
  helper there is nothing left to offer once the key is aside, so the box going is accurate; only the line's time on
  screen is short. Keeping a press's line past a read is page work for the next slice (with round 2's).
- NIT (declined): noHelper says "Update Kosmos and try again" while the no-make lines name no remedy. The no-make lines
  are the truthful ones everywhere (round 2); noHelper is slice 1's and unchanged here.
- NIT (declined): said() now accepts the no-make lines too; make() never throws them.
- NIT (declined): the web test fixtures keep the plain lines; they test the client, which shows whatever it is sent.
- NIT (declined): the source pin is redundant with the behaviour tests; kept as the cheap guard on a fourth send site.

### Page fix after round 3 (the residual rounds 2 and 3 both raised)
Built after all, because two reviewers named it: asideSaid keeps a successful set-aside's line, and the block, up
through a read that offers nothing, until a read with its own line, a new press, or leaving the company view replaces
it. Two web tests (a mutant without the new visibility term turns the first red); static set 4274/0.

#### Iteration 4 (Opus, blind, whole branch): no BLOCKER; one WARNING, two NITs
- WARNING (accepted): a read showing a key or offering Make did not retire the set-aside hold, so the old line could
  hold the block up again over a later empty read. Now retired by such a read; a test covers both (a mutant without the
  retire turns it red).
- NIT (accepted): a 200 ok with no line of its own no longer counts as a set-aside line.
- NIT (accepted): the failed-press check now starts from a held flag, so a press that forgot to clear it fails.

#### Iteration 5 (Sonnet, blind, whole branch): no issues; one NIT declined; converged
- NIT (declined): a view moving straight from one company to another would keep the hold. A computer is in one
  company at a time, and leaving one paints the non-company view (plusAdminKeyMaybe(false)), which retires it; the
  press-line hold has the same, older exposure.

