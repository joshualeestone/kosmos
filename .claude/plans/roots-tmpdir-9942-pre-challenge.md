---
pre_challenge: true
method: challenge-loop
branch: roots-tmpdir-9942
diff_hash: fd9b560ae50d115cd444c0e14524127a2e529473a8f1c2022f3b3b4844e8a1dd
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-05T20:16:31Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5, one blind reviewer at a time, Sonnet and Opus alternating, rounds 2 to 5 on the whole branch.
**Converged:** yes. Round 5 found no BLOCKER and no WARNING. The record of every finding follows, from the plan.

#### Iteration 1: Round 1 (Sonnet, blind): no BLOCKER; one WARNING, two NITs
- WARNING (accepted): movedHome was never checked against the temp folders, so a HOME around a caller temp folder
  could drop it. Tried a guard against os.tmpdir() and the fixed temp folders: the in-process tests passed, but from
  the command line (where os.tmpdir() IS the env's TMPDIR) it put all 7 rows back. Then a guard against the fixed
  folders alone: its removal mutant survived, because the fixed folders are never filtered from temps and other rows
  flag such a HOME. DECIDED: no guard (unobservable code); the controls (HOME at /tmp and around /var/tmp keep a tmpdir
  row) pin the behaviour, and the test now also runs the command, which caught the first guard (mutant M1 red).
  Residual: report(env) called in-process with an env whose TMPDIR is not the process's own drops that TMPDIR when it
  sits inside a moved HOME. The CLI always judges its own environment, so the only such callers are tests.
- NIT (accepted): the plan now names the HOME-under-the-profile case as by design.
- NIT (partly accepted): controls for HOME at the profile and a TMPDIR link out of the home were measured correct by
  the reviewer; the HOME-around-temp control is added, the other two are left (they pin unchanged rules).

#### Iteration 2: Round 2 (Opus, blind, whole branch): two BLOCKERs, three WARNINGs, two NITs; the approach was replaced
- BLOCKER 1 (accepted, measured in-process for linux and win32): HOME set around an inherited TMPDIR (company temp,
  pam_tmpdir) made the real temp folder read as not shared. The premise cannot be repaired from the environment, so
  the rule is reverted and the advice changed instead (Decision).
- BLOCKER 2 (accepted, measured from the command line): a HOME at /tmp still dropped its caller temp, unprotecting
  a DATA folder inside a live kosmos-* entry. Gone with the revert; the round 1 notes' "unobservable" claim was false.
- WARNINGs 1 to 3 and NITs 1 and 2: about the reverted rule, its plan text and its controls. All gone with it; the new
  test's three assertions are each aimed at what this branch changes, and each has a mutant that turns it red.

#### Iteration 3: Round 3 (Sonnet, blind, whole branch): no BLOCKER; one WARNING, two NITs
- WARNING (accepted, measured by the reviewer): "AGENT_WORKFORCE_* folders" was wider than the code; a TMPDIR inside
  RUNNERS_DIR or SYSTEMD_DIR still read shared (safe side, untrue advice). The text is now built from SANDBOX_VARS,
  and assertion 3 follows the advice for every folder named.
- NIT (accepted): the plan says the test was measured on this Mac only.
- NIT (accepted): the row now says "inside a moved HOME alone", and AGENT_WORKFORCE_HOME is among the names.

#### Iteration 4: Round 4 (Opus, blind, whole branch): no BLOCKER; two WARNINGs, two NITs
- WARNING 1 (filed, not fixed here, measured by the reviewer): main already drops a caller temp folder strictly inside
  a sandbox folder, so a sandbox folder set AROUND the shell's own temp folder makes it read as not shared (the same
  ambiguity as round 2, in #10018's deliberate exception). Not added by this branch, which changes text only; it is
  a decision about #10018's rule, filed as kosmos#10122. The row no longer claims the sandbox-folder route is free of
  it.
- WARNING 2 (accepted, measured by the reviewer): the plan said the loop catches an extra name; it did not. Assertion 3
  now also refuses any AGENT_WORKFORCE_* name outside SANDBOX_VARS, and that mutant is red.
- NIT (accepted): the test comment named "AGENT_WORKFORCE_* folder"; it names SANDBOX_VARS now.
- NIT (accepted): the row reads plainly ("set it inside one of these sandbox folders: ... (set one if none is). A temp
  folder only inside a moved HOME still counts as shared."), names USERPROFILE on Windows, and drops the card number.
- The reviewer confirmed the diff changes only text (nothing else reads it) and found the test stable for Linux CI.

#### Iteration 5: Round 5 (Sonnet, blind, whole branch, last round): no BLOCKER, no WARNING, two NITs; CONVERGED
- NIT 1 (declined): the advice holds only when the named folder is itself trusted; a sandbox variable at the real
  install is refused by trustedOwn, so a TMPDIR inside it still reads shared (safe side), and other rows flag it.
- NIT 2 (declined): on Windows the row names AGENT_WORKFORCE_HOME and USERPROFILE together; true, a little dense.
- The reviewer confirmed text-only, true for every folder named, and each assertion able to fail on its case.

### Final Ledger
- [BLOCKER] 2 raised (round 2), both accepted: the rule they found was reverted and the advice changed instead.
- [WARNING] 8 raised across 5 iterations: accepted and fixed, filed as kosmos#10122 (pre-existing on main), or gone
  with the reverted rule.
- [NIT] all recorded above, accepted or declined with reasons.
- Iteration 5 ended with no BLOCKER and no WARNING. Converged.
