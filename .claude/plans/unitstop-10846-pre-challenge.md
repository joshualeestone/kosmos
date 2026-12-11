---
pre_challenge: true
method: challenge-loop
branch: unitstop-10846
diff_hash: 05b03f76a4e10cac4d01172c9c6f791a068fcba201fc0474848a3caf870b131f
validation: passed
subdir_audit: passed
timestamp: 2026-12-11T20:04:45Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5 (blind reviewers: Opus rounds 1 to 3, a fresh Sonnet for rounds 4 and 5)
**Converged:** Yes: round 5 read the whole branch and found no BLOCKER or WARNING.
**Total findings:** 1 BLOCKER, 9 WARNINGs, 9 NITs
**Fixed:** all BLOCKER and WARNING findings | **Deferred:** NITs listed below | **Asked:** 0

Validation: the 88 test files that read install/setup.sh (found by grep), run through the queue on d75515abc6
(14:00 to 14:04 CST): 1,949 tests, 1,933 pass, 0 fail, 16 skipped. The first full run (781c502ba5) found
install.linux-board-4920.test.js red: setup.sh may carry no unit text in code and the ownership match named the
ExecStart directive; fixed in d75515abc6 by matching the quoted pair alone. The plan commit after it changes no code.

### After the PR (CI)
CI found test-support.tmpscope-first-9104.test.js red: the new test file did not require tmpscope first. Fixed (one line);
the guard and the file pass together (10 of 10). The 88-file run missed it because the guard reads every test file, not
setup.sh.

### Per-Iteration Breakdown
- **Round 1 (Opus):** BLOCKER the enable-link assertion could not fail (existsSync follows a dangling link); fixed
  with readdir. WARNING a sandboxed uninstall read the real units folder (linuxjob uses
  AGENT_WORKFORCE_LAUNCH/systemd/user); fixed, with a test against a real folder. WARNING a unit was deleted after a
  failed stop; fixed, linuxjob's notLoaded rule decides. WARNING the call site was untested; a source test added.
- **Round 2 (Opus):** WARNING a grep pipe under pipefail could read SIGPIPE as no match; replaced. NIT a kept unit
  counted as stopped; moved (later reversed, round 4).
- **Round 3 (Opus):** WARNING the not-loaded match was looser between the words than linuxjob's regex, the deleting
  direction; now linuxjob's rule word for word, one line, one word, with two tests that went red on the old glob.
- **Round 4 (Sonnet, fresh):** WARNING no timeout on the stop (linuxjob caps at 30 s); timeout 30 where it exists,
  and a line before the wait. WARNING _agents_stopped parity: the plist loop sets it for every job of this install,
  stopped or not, so round 2's move was reversed. WARNINGs on the exact-ExecStart and dangling-link limits: stated in
  the comment.
- **Round 5 (Sonnet):** no BLOCKER or WARNING. NIT "stopping" printed when systemctl does not run: fixed.

### Controls (each fix broken on purpose turns a test red)
wants link not removed (1 red), old folder rule (1), delete after a failed stop (1), capture without the set -e guard
(3), exit 5 not accepted (1), the call site changed (1), old loose glob (2), one-word rule dropped (1), no timeout
(5), kept unit not counted (4).

### Final Ledger
- [BLOCKER] enable-link assertion could not fail: FIXED (round 1)
- [WARNING] sandbox read the real units folder: FIXED (round 1)
- [WARNING] unit deleted after a failed stop: FIXED (round 1)
- [WARNING] call site untested: FIXED (round 1)
- [WARNING] grep pipe under pipefail: FIXED (round 2)
- [WARNING] not-loaded match looser than linuxjob: FIXED (round 3)
- [WARNING] no timeout on the stop: FIXED (round 4)
- [WARNING] _agents_stopped parity with the plist loop: FIXED (round 4)
- [WARNING] exact-ExecStart and dangling-link limits: STATED in the comment (round 4)

### NITs (deferred)
- [NIT] The first test has no stub timeout, so the timeout branch is proven only in the failure cases.
- [NIT] Globals (_unit, _name, _au_*) are not scoped; later uses reassign before reading.
- [NIT] The tests run the function under /bin/bash, not dash.
- [NIT] The call-site test reads source text, not a run of the uninstall.
