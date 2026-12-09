# winrestore-9689: the backup restore test's failed-write arm runs on Windows

Part of kosmos#9689 (the nightly windows-rest run on main, 12-09 run 48278539799, shard 4).

## Finished looks like
engine/backupboard-10517.test.js passes on Windows with the arm "a finish that stopped before the rooms' list landed"
still proving what it says: the rooms' list write fails, the finish stops there and says so, and a second finish from
the same text points the rooms home.

## Cause
The arm made the new Kosmos's data folder read-only (chmod 0o500) so the list could not be written. Windows ignores a
folder's mode bits, so the write landed, `because` was undefined, and the match failed (both tries, 8 s).

## Decision
The store refuses the one write instead: the test swaps `store.saveFlushed` (restoreworld calls it through the module
object, `store.saveFlushed(to, got.text)`) for one that throws EACCES on projects.json, and puts it back in a finally.
It counts the refusals and requires exactly one, so a change that stops writing the list there cannot pass vacuously.
Rejected: skipOnWin32 (finishBoard runs on Windows, so the arm is owed there); a directory in the list's place
(finishBoard sees something there and skips the write, a different branch).

**Weakest premise:** a refused rename/write through the store stands in for every way the disk can refuse; the
read-only-folder case on a Mac is no longer exercised by this arm. finishBoard's catch does not look at the error, so
the cause of the failure does not change its path.

## Checks
- node --test engine/backupboard-10517.test.js: 33 of 33 pass (Mac).
- Control: restoreworld changed to carry on after a failed list write: this arm, and only it, goes red (32 pass, 1 fail).
- The PR's own windows job does not select this file (it runs in windows-rest); the next nightly run shows it.

## Also: engine/tmuxquiet-10529.test.js (mine, kosmos#10529), red in the same nightly run
Both arms were red on Windows: the fake tmux is a /bin/sh script run by its shebang line, so it never ran ("status
never asked: []", control 0 calls). Skipped on Windows with skipOnWin32 and listed in ALL_SKIP_OK, because the subject
does not exist there: a Windows board has no tmux (its agents run under win32roster), so tmux's "no server running"
cannot reach its log. Not the #8378 exception (no Windows arm is owed). On the Mac both arms run and pass.
Checks: tmuxquiet 2 of 2; test-support.skip-on-win32 4; tools.windows-tests-args-9411 6; tools.windows-tests-schtasks-7247
37; engine/windows-tests-1777 31; tools.pwsh-cache-9024 11, all pass.
The third red in that run, server.stepuptrust-9852, is Renet's (kosmos#9852), not touched here.

#### Iteration 1 (Sonnet, blind, the backup arm)
No finding in the changed arm: the stub reaches the one projects.json write (restoreworld holds store as a module
object), is restored in a finally, the test is synchronous so nothing interleaves, and refused === 1 makes a bypass red.
It flagged two other spots in the file as Windows risks (fs.symlinkSync arms, a '/board/messages.jsonl' suffix).
Measured instead of reasoned: the Windows run's log shows exactly one red arm in this file, the one fixed here; the
symlink arms passed on the hosted runner. Not changed.

#### Iteration 2 (Opus, blind, the tmux skip)
The skip is legitimate and not the #8378 exception: a Windows board does call tmux (permgrow's tick, paneSession), finds
none (Kosmos neither ships nor uses it there), and since #10529 the stderr is piped anyway. Taken:
- [IMPORTANT] The new ALL_SKIP_OK entry sat between kosmos#10274's comment and its entry, so that comment read as this
  file's. Moved above it.
- [NIT] "a Windows board has no tmux" was loose: reworded to "finds no tmux when it asks (Kosmos neither ships nor uses
  tmux there)", the same string in the test and in ALL_SKIP_OK (engine/windows-tests-1777 requires the match; 31 pass).
