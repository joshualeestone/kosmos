# roots-tmpdir-9942: a TMPDIR inside a moved HOME is the sandbox's own (#9942)

## Problem (measured on a Mac, 12-05, at origin/main efe50d109d)
The TMPDIR row says "set it inside the sandbox". A tester who moves HOME (without AGENT_WORKFORCE_HOME) and puts
TMPDIR inside it got 5 more rows marked real, HOME among them ("holds the real install's folders"). The real temp
folder HOME "held" was the tester's own TMPDIR: realAnchors counts the caller's TMPDIR as a real temp folder unless it
is strictly inside a SANDBOX_VARS folder, and HOME is not one. Arm A (TMPDIR in HOME): 7 rows; arm B (TMPDIR in
AGENT_WORKFORCE_DATA): 2. The existing tests did not see it because sandboxEnv sets AGENT_WORKFORCE_HOME.

## Decision
In realAnchors, a moved HOME (USERPROFILE on Windows) that is away from the real install counts like a sandbox
folder for the temp rule: a caller temp folder strictly inside it is not a real temp folder. "Away" uses the
trustedOwnAt rule minus the temp folders (which are what is being decided): not at or around the profile, not at,
around or inside a real folder or an account tree. The TMPDIR row's advice names where it may go.

Rejected: adding HOME to SANDBOX_VARS (it would change what marks a sandbox and the half-sandbox count).

## Weakest premise
That a moved HOME passing this narrower test is never the real board's home. The full trustedOwn check (with links
followed) still runs on HOME itself in untrustedOwn, so a HOME that fails it is still flagged on its own row.

Also by design (review 1 NIT): a moved HOME inside the profile but outside every real folder and account tree
(such as ~/zz/sub) passes, as trustedOwn already allows; HOME at or around /tmp, /var/tmp, /private/tmp or
os.tmpdir() never does (review 1 guard).

## Tests
- New test: sandboxEnv without AGENT_WORKFORCE_HOME reads nothing beyond the by-design rows; controls: TMPDIR around
  the moved home, and a moved home inside ~/.config, still read shared. Skipped on Windows (test folders sit in AppData).
- Mutant: origin/main's print-roots.js turns it red, naming set:KOSMOS_HOME, runners, own:HOME, tmpdir:TMPDIR/TMP/TEMP.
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
