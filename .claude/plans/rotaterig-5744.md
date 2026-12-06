# rotaterig-5744: the lost-key case, measured on the local company-backup rig (kosmos#5744)

## Why
#5744's code has been merged since 10-11: a member whose computer lost its backup key gets a new one under the next
key epoch, with no operator. It was never seen working end to end, because company backup is off in production. The
local rig of #8529 (`tools/companybackup-e2e-8529.js`: a real board, a real debug coordinator and relay, a loopback
bucket) has been able to run a company backup since 12-03. This adds the lost-key case to it.

## Change
`tools/companybackup-e2e-8529.js` only. With `FEDPROOF_ROTATE=1` the run goes on after step B4:
- R1 (2 checks): K's `backupkeys` folder is deleted; the coordinator holds one member key, epoch 1 (control).
- R2 (4): a new file is written, then one backup run. It does not go up; the coordinator still holds only epoch 1 with
  the same key; the bucket has nothing new; the refusal is the rotation wait.
- R3 (6): a day is made to pass, then ONE backup run (since review 1). The backup goes up; the coordinator holds epoch 1
  unchanged and a new key at epoch 2 for the same member; every object of the first backup is still in the bucket at
  the same size; the new manifest is under epoch 2; every new object is under epoch 2.
Without the switch the run is the 30 checks it was. `STEP_CHECKS` gains the three steps only under the switch, so the
"every check ran" count holds in both modes.

## How "a day later" is made
The coordinator's once-a-day rule (`ROTATE_EVERY_SECS`, memberkey.rs) is a constant with no test knob in a running
binary, and the board backs off for an hour after the refusal. So the step:
- ages the member's key row by 25 hours in the sandbox coordinator's own database (the same UPDATE as the
  coordinator's `backdate_member_key_for_tests`);
- sets the board's kept wait to the past through `engine/backupstate.js`, run with K's environment.
Both are files of the throwaway sandbox.

## Rejected
- Waiting a real day with a kept sandbox: a rig nobody reruns.
- A coordinator environment variable that shortens the day: a knob in the production binary to serve a test.
- A separate harness file: it would copy most of the 800 lines (sign-up, join, teardown), and
  `tools.fedproof-helpers-in-sync-6287.test.js` exists because such copies drift.

## Measured first (12-04, at 4736d26c3c, when R3 still made up to three runs; superseded by the section after it)
- `FEDPROOF_ROTATE=1`: VERDICT PASS 42 of 42, twice.
- Default: VERDICT PASS 30 of 30.
- Control, the ageing set to 0 seconds (K's wait still set to the past): 38 of 42. The four R3 checks that need the
  new epoch fail (three runs all answer "at most once a day"), and "the first backup's objects are still there"
  passes. So R3 passes because the day passed, and for no other reason.

## Measured again after review 1 (12-04 and 12-05, relay b4b7c103f8; R3 is now ONE run after the day)
- `FEDPROOF_ROTATE=1` at 304f41f5af: 42 of 42.
- Control A, the coordinator's row not aged (K's wait moved): 38 of 42, the four R3 checks that need epoch 2 red.
- Control B, K's wait left in place (the coordinator's row aged): 38 of 42 at 304f41f5af, the same four red. So each
  half of "a day passes" is needed by itself. This control also found a defect in the rig: the check "a day is made
  to pass" stayed green, because it matched a line the child printed whether or not the write had happened.
- Fixed in 60f003d461 (the child reads the wait back and says "now past" only for the stored past value):
  42 of 42 with the fix; control B again 37 of 42, that check red with "NOT moved" beside the same four.
- Default (no `FEDPROOF_ROTATE`) at 60f003d461: 30 of 30.
- After the review 2 fixes (real-path sandbox check, a busy wait on the two reads): 42 of 42 with the switch, 30 of 30
  without, both on 12-05.

## Not proven
- That the company can still open the first backup after the member moved to epoch 2. That is a restore (#5536).
  R3 shows only that its objects and its key row are untouched.
- Production. Company backup is off there (#8526).
- A key lost in the middle of an upload, or two losses in two days.
- That K did not TRY to write a first-backup object again. The check reads the bucket's index (same key, size and
  time), and the fake bucket refuses a second write of a key it holds, so an attempt would leave no trace there.
- That the epoch 2 key on the coordinator is the one K now holds on disk. "A new key" is read from the coordinator
  only, where two rows can never share a key anyway.

## Weakest premise
That deleting the `backupkeys` folder is what "lost its key" looks like on a real computer. A new install also loses
the backup state and the device key; this run keeps both. A lost device key is a different computer to the
coordinator and is not this card.

## Left as they are after review 3 (three notes, none changes a verdict)
- "Every object of the first backup is still in the bucket at the same size" cannot go red against this fake bucket
  while the client keeps sending `if-none-match: *`: the bucket has no delete and refuses a second write. It is a
  guard on that header, not evidence about the rotation. It passed in both controls too.
- If the sandbox check ever refused the delete, R1 would go red and R2 and R3 would still run, one state write
  included. That write goes through the board's own data root, which `boardEnv(K)` pins inside the sandbox.
- With `FEDPROOF_KEEP=1` the kept `reader-handoff.json` names the epoch 1 key folder, which this mode has deleted
  on purpose. A kept rotate run cannot be read back with that handoff.
