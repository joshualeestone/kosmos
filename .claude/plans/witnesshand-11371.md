# witnesshand-11371: the Windows-update witness test fires its timer by hand

Card: #11371. Tests only.

## What went red
main at 5e24468426, `suite (node 3/3)`, on a busy CI Mac. Two tests in `engine/update-autoalive-win32-9987.test.js`:
`control: begin() answered ok and no record was written`.

## Cause
The tests set the helper witness to 20 ms. When it fires it removes the record, and the tests first check that the record
is there. If 20 ms pass before that check, the record is already gone. The product is right.

## Change
`holdWitness()` gives the witness a delay no other timer uses and catches its callback. `fireWitness()` runs it, and fails
if none was armed. `clear()` puts `setTimeout` back. Every test in the file that arms the witness uses them.

## Measured
- Old file with 40 ms of delay before the check, or 100 ms right after the witness is armed: the same two tests fail with
  CI's message. New file with either delay: passes.
- With the witness made to do nothing, three tests fail.
- The other files with a short witness (`update.win32-arm`, `-rollback-3017`, `-rollback-11076`) pass with the 100 ms delay,
  so they are left alone.

## Rejected
- A longer real window: it only moves the limit, and makes the file slower.
- A new seam in `update.js`: product code for a test that can do it itself.

## Weakest premise
Three of the tests run on Windows only, so this Mac skips them. CI's Windows job is what checks them.
