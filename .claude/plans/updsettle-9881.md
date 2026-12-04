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
- `updateVerdict`: an attempt with `code == null` no longer outranks a changed version. A changed version with no
  exit code is `done`.
- Kept: a REAL non-zero exit still outranks a changed version, as #553 pins ("failed outranks everything, including
  a version that looks changed"). Its reason is not recorded; the likely one is an installer that stopped after the
  files were swapped, which may leave a half-done install, so "failed" stays the honest word there.
- web.update-verdict.test.js: a #9881 test (no code with a changed version is done, with and without a seen reboot;
  the controls: no code with the same version is failed, a board not reached keeps the record).

## Not changed
- Why the Cloud box recorded an end with no code (probably the user unit's restart signalling the installer). The
  wording is now right either way; the cause is noted on the card, not measured.
- Windows' own sentences and the rollback arm.

## Weakest premise
That `code == null` with a changed version always means the install ran to its end. A board that came back on the
new version after the installer was killed mid-way could be a partial install that still serves; that case had the
same exposure under "done" for an installer that recorded nothing at all, which is the Mac's normal success path.
