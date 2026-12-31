# poolrestore-10544: restore reads chunks from the epoch's pool (kosmos#10544, Mac side, restore slice)

## Why now
The relay grants pool chunks for a restore read since relay#1172 (coordinator/src/content.rs: a pool key of the
request's epoch that the manifest's recorded pool list names). The connector signs the pool routes since relay#1173.
Restore must read pool manifests BEFORE any Mac uploads to the pool, so no backup can exist that this app cannot
restore. The upload slice comes next (kosmos-poolup-10544).

## The change
- engine/restorefetch.js keyProblem(key, ctx, { pool }) : with pool === true, a key's fourth part may be `pool`
  instead of the manifest's period. Everything else is unchanged: org, member, 64 lowercase hex, and another epoch
  keeps the ANOTHER_EPOCH sentence.
- Only plan() passes { pool: true }. personalrestore.js:183 checks the MANIFEST's own key with keyProblem and no
  option, so a manifest key in the pool is still refused (a manifest is never a pool object).
- restorerun.js keyOk already allows any well-formed five-part key; only its comment changes.

## Decided
- No check that a pool key's last part equals the chunk name it is listed under: the key only locates the object;
  backuprestore opens every chunk under its listed NAME and the manifest's naming key, so a mislisted key reads as
  "did not verify", never as data. The manifest is device-signed, so only the member's own device lists keys.
- Strict boolean (pool === true) so a stray truthy value never widens the rule.

## Weakest premise
That the read route answers pool keys exactly as its docs say. The test's fake applies that rule; the relay side is
covered by its own tests (relay#1172). A live drill waits for the upload slice (no pool object exists yet).

## Checks
- engine/restorefetch-pool-10544.test.js: 3 tests (real snapshot moved into the pool restores byte for byte; epoch and
  shape refusals; no option means no pool).
- Mutants: drop the option in plan() (2 red); accept a truthy option (1 red).
- Pinned: restorefetch-5536, personalrestore-7404, restoreresume-5536, engine.reachable: 75 pass, 1 skip (disk), 0 fail.
