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

## Review log
- Round 1 (opus): 0 BLOCKER, 1 WARNING, 0 CONVENTION, 2 NIT.
  - WARNING (outside this diff, relay repo): the reviewer Work screen's chunkKeyOk (console-bundle/work-open.js:146)
    copies the old rule and would show pooled chunks as unreadable. CARDED kosmos-relay#1174 (mine): it must merge
    BEFORE the Mac upload slice, so no pooled backup exists while Work refuses it. Not in this PR: another repo, and
    relay merges are held for the 0.8.82 cut.
  - NIT, kept: no personalrestore end-to-end pool test; it goes through the same readGrantFetcher().plan(), and its own
    check at personalrestore.js:183 is the manifest key, which stays strict. Test 3 pins only keyProblem's default
    (round 2 NIT: it would not catch { pool: true } added at personalrestore.js:183; the relay's own mine(row key)
    check still refuses a pool manifest key).
  - NIT, moved to the upload slice: a device-signed manifest naming a pool key the coordinator never recorded makes
    the route refuse its whole batch, so restore stops instead of losing one file. The upload slice must record every
    batch before the manifest counts as a backup (the relay already treats a part-recorded list as no backup).
- Round 2 (sonnet): 0 BLOCKER, 0 WARNING, 0 CONVENTION, 1 NIT (the test 3 wording above, reworded). CONVERGED.
- kosmos-relay#1174 built on branch workpool-1174 (local; pushed after the 0.8.82 cut, relay merges held meanwhile).
