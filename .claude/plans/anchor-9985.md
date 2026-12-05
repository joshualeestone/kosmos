# anchor-9985: only a board on the account's own anchor registers the person's board and watchdog tasks

**Posture:** production

## Finished looks like
1. A board started with a changed LOCALAPPDATA or USERPROFILE (and no AGENT_WORKFORCE_*) never registers, refreshes or switches the person's `Kosmos\board` or `Kosmos\board-watchdog`, whatever state they are in; it serves from where it is and says why at boot.
2. A board on the account's own anchor (every ordinary launch, the logon task, an update, a named world) registers and refreshes as before, and so repairs a task already pointed elsewhere.
3. Sandboxes (AGENT_WORKFORCE_DATA, another AGENT_WORKFORCE_HOME) stay with #9557's guard.

## Measured (12-05, the Windows box)
A second Kosmos.exe started with LOCALAPPDATA and APPDATA pointed at a test folder handed off to the installed Kosmos.exe, which inherited that environment; its boot rewrote both tasks to run the test folder's engine. Restored by hand within minutes (#4382).

## Shape (decided)
- The account's own anchor is read from the account (os.userInfo().homedir + AppData\Local\Kosmos\runtime), never from the environment; compared through realpath (8.3, junctions) and case.
- notOwnAnchorRefusal guards ensureInstalled (before any schtasks call; action left-elsewhere, ok: true, so the hand-off does not happen), ensureWatchdog, and Settings' setStartAtSignIn.
Rejected: comparing with the anchor the existing task names (round 1: a task already hijacked could never heal, and a missing task was still registered from the test folder); guarding the uninstaller (an uninstall is the person's act on the install that asked, with that install's folders).

Weakest part: an account whose LOCALAPPDATA a person set elsewhere (to D:\) never registers the logon task; said at boot. The rule fails open if the account cannot be read. Not run live: the double-clicked second copy with a normal environment needs a VM or spare user.

## Tests
engine/win32board.anchor-9985.test.js (9): the measured case, a missing task, the person's own launch refreshes (control), another spelling of the own folder (control), a sandbox is #9557's (control), Settings' watchdog and switch from a redirected launch, the boot's sentence and the hand-off's rule. 5 fail on the old code. Two existing suites that keep their anchor in a temp LOCALAPPDATA name it as the account's (accountAnchorDir). 911 related and policy tests pass.
