# autoalive-9987: Windows, an automatic update whose helper dies before stopping the board leaves no stale record

**Posture:** production

## Finished looks like
1. When an automatic update's Windows helper answers ok and then dies before it stops the board, the record it left (logs/install.auto) is removed, so a later board start does not say the update "did not finish" about an attempt that may be days old.
2. A board restarted within the hour after that still holds the next automatic attempt (the hold moves to install.auto.failed).
3. A record is never removed while the swap may be under way (a journal past staged, or one that cannot be read), and Mac, Linux and the rollback path are unchanged.

## Shape (decided)
The helper witness (armWindowsHelperWitness), when it ends an automatic attempt with the board alive, calls noteAutoEndedAlive(null, { windowsWitness: true }): the Windows half of the Mac's noteAutoEndedAlive. The `null` exit code is what makes keepAliveFailure count it as a failure (only 0 is success). It removes the record, writes the hour's hold to install.auto.failed (which seedAutoFailure reads) when the version did not land, and logs a Windows line naming update-apply.log. Best effort: a throw there never crashes the board.
On Windows the hour runs from when the witness SAW the failure (the witness passes it as failedAt, the same moment as the in-memory hold's autoFailedAt; review 2: passed, not read from module state), not from the attempt's start: begin() downloads before it answers, so the start is minutes earlier and the hold would end early. Elsewhere (#10255) it runs from the attempt's start, as before.
Rejected: ignoring old records at boot (the card's other shape): it would keep a stale record on disk and still say "did not finish" within the hour.

Weakest part: a helper that is merely slow past the witness window and then completes the swap loses its record, so the new board prints no "started again after its automatic update" line (the witness already treated it as dead before this change; the stamp is then dropped because the version landed).
Accepted residual (review after the rebase): a helper slow past the window that then FAILS and rolls back. The restarted old-version board holds correctly (the stamp), but it never says "did not finish": the record is gone and the witness's line was logged by the board that was then stopped. The hold is the part that protects the person; the missing line is a log line. Before this change the same case printed a "did not finish" line about it, true then, but the same mechanism also printed it about attempts days old, which is this card. What would change it: a person missing that line.

## Rebased onto main 91b50ba50f (2026-12-16)
Main's #11076 changed the same witness block (a helper that refused before its first step is worded with its reason, read by token). One conflict, resolved by keeping both: #11076's refusal-aware noteAttemptEnd, then this branch's automatic-attempt call. For a refused automatic update the witness passes the refusal's own reason (helperReason), so the automatic line says "the update helper refused to start it (reason)" (reviews 3 and 4); a helper that died is said as before. After the rebase the update tests ran 275 pass, 0 fail, 2 skipped (27 files, #11076's rollback tests included). A fresh challenge loop reviewed the resolved branch.

## Tests
engine/update-autoalive-win32-9987.test.js (10):
- the record removed and no later "did not finish";
- the hold kept across a restart, its stamp dated from when the witness saw the failure (a 40 ms gap before a 300 ms witness window, well above Windows timer granularity: 10 runs clean; control: dropping that date fails it);
- the stamp dropped after the hour (control);
- the record kept while the witness has not fired (control);
- a helper only slow and then landed: no hold and no false "did not finish" (it writes the witness's leftover state by hand and proves what the next boot does with it, not that the witness produces it);
- no stamp for a record naming the version already running (control);
- the record kept when a valid journal is past staged (control), and when the journal is unreadable (control);
- a REFUSED automatic attempt (a finished not-started journal, planted through win32apply's own writer): the record removed, the hold kept, and the line says the refusal's reason (review 3; control: fails on the version that did not pass the reason);
- a person's own Update press whose helper dies leaves an existing automatic record alone and writes no stamp (review 3; control: removing the opts.auto gate fails it).
Named-Kosmos markers stripped and the anchor proven inside the sandbox. 2 of the original tests fail on the old code.
