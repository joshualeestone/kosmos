# alivebackoff-10255: a failed automatic update that leaves the board alive keeps its hour's backoff (kosmos#10255)

Found 12-06 while watching #9915 on sandboxed boards built from the served bytes. On a Mac, an automatic update that
fails BEFORE the installer stops the board (exit 96 or 97, a pre-setup refusal, an offered version that cannot be
fetched) leaves the board alive. `noteAutoEndedAlive` then removed `logs/install.auto`, and `install.auto.failed` was
never written, so the hour's backoff lived only in memory (`autoFailedAt`). The next board life (a person's restart,
the watchdog, a reboot) installed again on its first look. Measured: failure 20:15:05, restart, new attempt 20:18:27.
The #9915 fix covered only the failure that restarts the board (control measured the same day: held, 1 attempt in
5.5 min).

## Finished looks like
A failed automatic attempt that leaves the board alive holds the NEXT board life for the rest of the hour, by the
same `install.auto.failed` stamp the restart branch keeps; a code-0 end, a landed version, or a record with no usable
start keeps nothing; after the hour the stamp holds nothing (seedAutoFailure's existing ageing).

## Change (engine/update.js)
- `keepAliveFailure(rec, code)`: writes `{to, at}` (at = the attempt's start, capped at now) to install.auto.failed
  when code is not 0 and the record's version did not land (`notLanded`). Called by `noteAutoEndedAlive` BEFORE it
  removes the record.
- `noteAutoEndedAlive(code)`: the exit path passes `realCode` (install.status's code for this attempt, else the
  child's); the spawn-error path passes `null`, which is a failure.

## Rejected
Keeping the install.auto record when the board stays alive: the next boot would log "did not finish" again about an
attempt already reported (the Windows #9987 wrong-line problem).

## Tests
engine/update-alivebackoff-10255.test.js: alive failure (96) holds the next life and writes the hold line once;
code-0 alive end keeps no stamp and the next life installs; a stamp over an hour old holds nothing. Red on main
(no stamp file) before the change.

## Not covered (deliberately)
- A failure the installer's shell could not write to install.status (a full disk, a read-only logs folder) reads as
  code 0 (the child's own exit), so it keeps no stamp: the pre-existing residual the exit handler's comment names.
- Windows: noteAutoEndedAlive returns at once on win32 (its Windows half is #9987), so this keeps nothing there.

## Review rounds
- 1 (opus): the test passed the code on the child's exit, not through install.status as production does; no
  spawn-error case; a record with no usable start kept nothing (now: from now, as seedAutoFailure). Fixed.
- 2 (sonnet): the comment named failures the code does not all catch and left out Windows. The comment was the loop's
  own, so it was cut to what the test file guards; the two gaps are written above instead. Added cases: a landed
  version keeps nothing, no start keeps a stamp from now.

## Weakest premise
The measured restart was mine; any new board life reads the stamp once the same way, so the case is the same.
