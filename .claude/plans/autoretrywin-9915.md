# autoretrywin-9915: the Windows writer for #9915's automatic-update backoff

**Posture:** production

## Finished looks like
1. On Windows, after an automatic update whose swap fails and is rolled back, the restarted board does NOT start another automatic attempt within the hour (it did, measured on the served 0.8.47: "another attempt at first look").
2. A download failure inside begin() (board still running): unchanged, one attempt then held.
3. The served #9915 reader holds on the record exactly as for the Mac (control B), and an update that LANDED holds nothing.

## Choice (Splinter 21:04 asked for the smaller of two)
Picked: noteAutoStart writes the same `logs/install.auto` record on Windows, called from beginWindowsInstall once begin() has answered ok (`{ windowsBegun: true }`).
Rejected: the helper's rollback writing `install.auto.failed`. The helper cannot tell an automatic attempt from a person's Roll back press, so it would hold automatic updates after manual rollbacks too, and it is a second writer (win32apply, a separate process) for a record the board already knows how to write and read.
Why not the existing call: on win32 `installLaunched` is set as soon as beginWindowsInstall returns, before begin() has answered, so the Mac-side call site (maybeAutoInstall) would record an attempt begin() may still refuse (OneDrive, Program Files, a failed download). That call keeps returning on win32; only the begin()-answered-ok path writes.
Also: the Windows lines name the update helper's log (`<root>\.kosmos-update\update-apply.log`) instead of the Mac's install.log, which Windows does not keep (the old reason noteAutoStart was Mac-only).

Weakest part: a helper that answers ok and then dies BEFORE stopping the board leaves the record; the next board life (whenever it starts) within the hour is held, and it says "did not finish". That is the right answer for an attempt that did not land, but the hold starts at the attempt, not at the board's next start.
What would change my mind: a Windows case where begin() answers ok for something that is not an install attempt.

## Tests
- engine/update-autoretry-win32-9915.test.js (4): the rolled-back swap holds the next life; the boot line names update-apply.log; nothing recorded before begin() answers or when it refuses; a landed update holds nothing. Against origin/main: the first two fail, the two guards pass.
- Harness (work\t9915, the served engine vs this branch's engine, separate processes on throwaway roots): open case 1 -> 0 attempts; control A 1 and 1; control B 0 and 0; control C (landed) 1 and 1.
- All 21 update*.test.js files + policy tests: 294, 290 pass, 2 skipped; engine/update-pause-6620.test.js fails 3 tests identically on origin/main on this box (run alone, both), pre-existing.
