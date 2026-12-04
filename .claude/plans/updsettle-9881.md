# updsettle-9881: a working update must not be called a failure

Card: kosmos#9881 (Ice Cream Kitty, found 2026-12-04 05:20 CST updating the Kosmos Cloud test box from 0.8.44 to
0.8.45 from its own Settings).

## Why
The overlay said "The update did not take. The installer could not be started. Kosmos is still on 0.8.45." after an
update that worked. `updateVerdict` (web/index.html) returns `failed` for any ended attempt of this press whose code
is not 0, before it looks at the version. An attempt ended with NO code (`code: null`: the installer child was
killed by a signal, or its spawn error fired) reads as "could not be started", even when the board came back on
another version, which shows the install ran.

## Change
- `updateVerdict`: an attempt of this press ended with NO exit code, with the board back on another version, is a
  new verdict `cut-off`. Only the interrupted-install marker can make that pair (review 1 traced every source of
  `code: null`): the installer started the new board and was then stopped, so setup's last steps (the login job or
  unit hand-over, the Cloud nightly timer, cleanup) may not have run.
- `updateSettleText` `cut-off`: "Kosmos is on X now, but the update stopped before it finished. Some of its last
  steps may not have run." plus the installer's notes. The overlay shows it with its one Reload button, like the
  other settled sentences.
- Decided against plain `done` (round 1 WARNING): it reloads into the finished board and nothing else on screen
  shows the interruption, since `updateAttempt` is read only by this overlay.
- Kept: a REAL non-zero exit still outranks a changed version, as #553 pins. Its reason is not recorded; the likely
  one is an installer that stopped after the files were swapped.
- Tests: the verdict (cut-off with and without a seen reboot; controls: same version still failed, a board not
  reached keeps the record, another press's record decides nothing) and the sentence (names the version and the
  notes, says nothing failed to start; the failed arm unchanged). Both arms mutation-checked.

## Not changed
- Why the Cloud box recorded an end with no code (probably the user unit's restart signalling the installer). The
  wording is now right either way; the cause is noted on the card, not measured.
- Windows' own sentences and the rollback arm.

## Weakest premise
That the Cloud box's no-code end really was a cut-off installer, not a finished one whose end was lost. If the box's
install finished every step, "some of its last steps may not have run" is a needless worry, though still true as a
"may". Measuring why the shell ended without a code on a Cloud box is follow-up work, named on #9881.
