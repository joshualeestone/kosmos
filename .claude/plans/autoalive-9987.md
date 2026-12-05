# autoalive-9987: Windows, an automatic update whose helper dies before stopping the board leaves no stale record

**Posture:** production

## Finished looks like
1. When an automatic update's Windows helper answers ok and then dies before it stops the board, the record it left (logs/install.auto) is removed, so a later board start does not say the update "did not finish" about an attempt that may be days old.
2. A board restarted within the hour after that still holds the next automatic attempt (the hold moves to install.auto.failed).
3. A record is never removed while the swap may be under way (a journal past staged, or one that cannot be read), and Mac, Linux and the rollback path are unchanged.

## Shape (decided)
The helper witness (armWindowsHelperWitness), when it ends an automatic attempt with the board alive, calls noteAutoEndedAlive({ windowsWitness: true }): the Windows half of the Mac's noteAutoEndedAlive. It removes the record, writes the hour's hold to install.auto.failed (which seedAutoFailure reads) when the version did not land, and logs a Windows line naming update-apply.log. Best effort: a throw there never crashes the board.
Rejected: ignoring old records at boot (the card's other shape): it would keep a stale record on disk and still say "did not finish" within the hour.

Weakest part: a helper that is merely slow past the witness window and then completes the swap loses its record, so the new board prints no "started again after its automatic update" line (the witness already treated it as dead before this change; the stamp is then dropped because the version landed).

## Tests
engine/update-autoalive-win32-9987.test.js (6): the record removed and no later "did not finish"; the hold kept across a restart; the stamp dropped after the hour (control); the record kept while the witness has not fired (control), when a valid journal is past staged (control), and when the journal is unreadable (control). Named-Kosmos markers stripped and the anchor proven inside the sandbox. 2 fail on the old code. 191 related and policy tests pass.
