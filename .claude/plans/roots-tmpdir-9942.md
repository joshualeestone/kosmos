# roots-tmpdir-9942: a TMPDIR inside a moved HOME is the sandbox's own (#9942)

## Problem (measured on a Mac, 12-05, at origin/main efe50d109d)
The TMPDIR row says "set it inside the sandbox". A tester who moves HOME (without AGENT_WORKFORCE_HOME) and puts
TMPDIR inside it got 5 more rows marked real, HOME among them ("holds the real install's folders"). The real temp
folder HOME "held" was the tester's own TMPDIR: realAnchors counts the caller's TMPDIR as a real temp folder unless it
is strictly inside a SANDBOX_VARS folder, and HOME is not one. Arm A (TMPDIR in HOME): 7 rows; arm B (TMPDIR in
AGENT_WORKFORCE_DATA): 2. The existing tests did not see it because sandboxEnv sets AGENT_WORKFORCE_HOME.

## Decision (after review 2)
Change only the TMPDIR row's advice: put TMPDIR inside one of SANDBOX_VARS (AGENT_WORKFORCE_DATA, _PROJECTS,
_WORKERS, _LAUNCH, _HOME). The text is built from SANDBOX_VARS, the list the caller filter uses, so the two cannot
drift (review 3: "AGENT_WORKFORCE_* folders" was wider than the code; RUNNERS_DIR and SYSTEMD_DIR still read shared). The rule stays as on main: a caller temp folder only inside a
moved HOME is a real temp folder.

Rejected (rounds 1 and 2): counting a caller temp folder strictly inside a moved HOME as the sandbox's own. Review 2
measured the flaw in the premise: from the environment alone, "the tester put TMPDIR inside the moved HOME" cannot be
told from "the tester set HOME around the TMPDIR their shell already had" (a company C:\Temp, pam_tmpdir's
/tmp/user/<uid>). On Linux and Windows that rule called the real temp folder not shared, a false safe. A tool that
must never call a shared folder safe keeps the false alarm and fixes the advice that led testers into it.

## Weakest premise
That a tester reads the row's advice. If they do not, they still get the false alarm (safe side), never a false safe.

## Tests
- New test (runs on Mac and Linux, skipped on Windows, where the test folders sit in an account tree; MEASURED on
  this Mac only, Linux is first run in CI):
  1. From the command line, a TMPDIR inside AGENT_WORKFORCE_DATA with a moved HOME reads nothing beyond the
     by-design rows (the advice works).
  2. A TMPDIR only inside the moved HOME keeps a tmpdir row (pins review 2's refusal).
  3. The row names every SANDBOX_VARS folder, and for each one it names, a TMPDIR inside it reads no tmpdir row from
     the command line (the advice is checked true, not only present).
  It also requires the row to name no AGENT_WORKFORCE_* variable outside SANDBOX_VARS, which the loop never checks.
- Mutants: round 1's rule (b9c2b2badd) turns 2 red; origin/main's text turns 3 red; advice naming only four turns 3
  red; advice with AGENT_WORKFORCE_RUNNERS_DIR added by hand turns 3 red on the extra-name check (review 4: before
  that check it survived, and an earlier version of this line wrongly said the loop caught it).
- Whole file: 62 tests, 55 pass, 7 Windows skips, 0 fail.

## Review rounds

### Round 1 (Sonnet, blind): no BLOCKER; one WARNING, two NITs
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

### Round 2 (Opus, blind, whole branch): two BLOCKERs, three WARNINGs, two NITs; the approach was replaced
- BLOCKER 1 (accepted, measured in-process for linux and win32): HOME set around an inherited TMPDIR (company temp,
  pam_tmpdir) made the real temp folder read as not shared. The premise cannot be repaired from the environment, so
  the rule is reverted and the advice changed instead (Decision).
- BLOCKER 2 (accepted, measured from the command line): a HOME at /tmp still dropped its caller temp, unprotecting
  a DATA folder inside a live kosmos-* entry. Gone with the revert; the round 1 notes' "unobservable" claim was false.
- WARNINGs 1 to 3 and NITs 1 and 2: about the reverted rule, its plan text and its controls. All gone with it; the new
  test's three assertions are each aimed at what this branch changes, and each has a mutant that turns it red.

### Round 3 (Sonnet, blind, whole branch): no BLOCKER; one WARNING, two NITs
- WARNING (accepted, measured by the reviewer): "AGENT_WORKFORCE_* folders" was wider than the code; a TMPDIR inside
  RUNNERS_DIR or SYSTEMD_DIR still read shared (safe side, untrue advice). The text is now built from SANDBOX_VARS,
  and assertion 3 follows the advice for every folder named.
- NIT (accepted): the plan says the test was measured on this Mac only.
- NIT (accepted): the row now says "inside a moved HOME alone", and AGENT_WORKFORCE_HOME is among the names.

### Round 4 (Opus, blind, whole branch): no BLOCKER; two WARNINGs, two NITs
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

### Round 5 (Sonnet, blind, whole branch, last round): no BLOCKER, no WARNING, two NITs; CONVERGED
- NIT 1 (declined): the advice holds only when the named folder is itself trusted; a sandbox variable at the real
  install is refused by trustedOwn, so a TMPDIR inside it still reads shared (safe side), and other rows flag it.
- NIT 2 (declined): on Windows the row names AGENT_WORKFORCE_HOME and USERPROFILE together; true, a little dense.
- The reviewer confirmed text-only, true for every folder named, and each assertion able to fail on its case.

## Rebuilt on main, 2026-12-10

PR #10123 had sat since 12-05 and conflicted with main: #10018 added tests to the end of the same test file. The
eight commits were not replayed, since the first is the approach review 2 withdrew. The branch's net change (the one
TMPDIR advice line, its test, this plan) went onto origin/main as one commit. The conflict was two appended blocks;
both are kept, main's first. The whole test file passes (70 tests: 63 pass, the 7 Windows-only skipped). A mutant with
main's old advice line fails the #9942 test. One whole-branch review round runs on the rebuilt branch before it goes
to Baron.
