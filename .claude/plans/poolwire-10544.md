# kosmos#10544 poolup slice c2b: stat cache entries and prediction (spend nothing)

Parent plan: `.claude/plans/poolup-10544.md` section 1 (STAT CACHE, SCAN KEY) and 2d (PREDICTION). Stacked on c2a
(`poolwalk-10544`, PR #12068). Nothing reads the new output until slice d, and nothing here sends a request.

Plan review round 1 (opus) of the first draft found that one slice could not hold the stat entries, the prediction, the
gate hooks and the pool-mode walk: the gate (2e) needs this run's listing and predictions, which exist only inside
the snapshot, and the stat entries are built by the walk itself. So c2 is now three slices:
- c2b (this): the walk BUILDS each listed file's stat entry, and a prediction function reads the table. No spending,
  and nothing calls the prediction from a run yet (c2c does).
- c2c: pool mode (gate hook before the extend pass, extend pass, re-gate hook with per-file demotions that sets the
  worst case, the walk through storeBatch). Its requirements from that review are listed below so they are not lost.
- c3: the manifest phase, and the stat cache writes after a completed manifest.

## In this slice
1. LISTING: each listed file also keeps `mtimeNs` and `ctimeNs` (decimal strings from the bigint lstat the listing
   already takes) beside ino and size. The listing's other rules are unchanged.
2. SCAN KEY, per file (section 1): sha256 over a fixed JSON array of
   - the root's keepKeys for that file in their list order (keptKeys keeps that order, so it changes the bytes), or null,
   - the file's lineBlocks flag (`!!f.lineBlocks`),
   - maxText,
   - the KNOWN-SECRETS SIGNATURE in force when that file is masked: HMAC-SHA256 under poolNamingKey of secretmask's
     current set signature (a new export, `knownSecretsTag(key)`; secretmask already keeps a sha256 of the sorted set,
     and only an HMAC of it under the pool key is ever stored, never the digest itself). knownSecretsTag answers null
     while no set is loaded or after a build that threw (knownSignature null), and a null tag writes NO entry for that
     file (never-loaded and half-built mask differently, so neither may share a key),
   - the SCAN RULES HASH: sha256 over (path, bytes) of every file in the closure of LOCAL requires (`./x`, followed
     inside engine/) of backupscan.js and secretmask.js, plus backupsnapshot.js itself (not its closure). Computed AT
     MODULE LOAD (when backupsnapshot.js is first required), so an update that replaces files under a running process
     never hashes new rules for old code; a read failure there leaves the hash null and every entry unwritten. A test
     computes that closure independently and asserts the hashed list equals it. Cost, stated: any app build that
     changes one of those files unpredicts every entry once.
3. ENTRY BUILDING, when poolNamingKey is given (weekly or pool, every run that names pool chunks):
   - a stored file: `{ path, size, mtimeNs, ctimeNs, ino, scanKey, chunks, sealedBytes, names }`. names are the file's pool
     names in order (a per-file array beside `names`, review 17 of the parent). sealedBytes sums, for every piece,
     reused or not, a new backupformat export `sealedSizeOf(n) = 4 + 32 + frameSize(n) + 16`, checked against a real
     seal's length in a test.
   - a deterministic skip, by an EXPLICIT list of skip reasons (each named in code beside the sentence that makes it):
     scanFile's compressed and refused verdicts other than its catch-all `could not be checked` (backupscan.js:588-590,
     which a failed allocation also reaches); the walk's text over maxText, a line too long, a copy over twice the size,
     a keepKeys file that does not parse, a lineBlocks file with no whole line yet: `{ ..., skipped: true }`.
   - every other skip (grew, unreadable, replaced, over maxFile, scanFile's catch-all, any reason not on the list):
     no entry. An unlisted reason therefore costs a prediction, never a wrong zero.
   - no entry unless the known-secrets signature read before and after the file's scan is the same.
   - every entry passes the table's statEntryOf (the entry the table will accept); one that does not is dropped.
   Kept on takeSnapshot's `state` object (so its catch sees them too) and returned as `statEntries` on EVERY answer
   when poolNamingKey is given: the stored-manifest answer, the unchanged answer, every fail, and a thrown run (poolNames
   today rides only the stored answer, backupsnapshot.js:1186). ANY throw while building entries drops them all and
   never the backup (a catch around each file's entry building; the answer then carries `statEntriesDropped: true`).
   backuprun's stripState removes statEntries (and statEntriesDropped) from runBackup's result as it removes poolNames
   (backuprun.js:175-180), with a test: production already passes poolNamingKey when the switch is on (:270).
4. PREDICTION, `predictFiles(listedFiles, table, scanKeyOf, { floorMs, deadlineMs, now })` exported from a new module
   engine/backuppoolpredict.js: a listed file's stat entry PREDICTS when size, mtimeNs, ctimeNs, ino (compared as decimal
   strings) and its scan key all match; a file with no entry, or any field different, is unpredicted. The predicted
   names are the entry's names whatever the table holds for them: a weekly run records names it never sealed, and those
   cost today's cost in the gate, never nothing (parent 1 and 2e; plan review 2 B1). A SKIPPED entry predicts the file
   costs nothing. Per file it returns `{ path, predicted, skipped, chunks, sealedBytes, names, allProved, shortNames }`:
   allProved is true only when every name has a PROVED table entry (read with a new synchronous `table.peek(name)`),
   shortNames the ones whose lock is before floorMs (each an extend); chunks and sealedBytes are the entry's, which the
   gate needs for known cost. Plus the distinct predicted names. It yields every 2,000 files and ends with
   `{ ok: false, why: 'deadline' }` past deadlineMs (parent 1: bounded work, a wall-clock deadline).

## Not in this slice
- c2c, pool mode, with what plan review 1 asked of it:
  - B1: a `gate({ files, predictions })` hook after today's spend-nothing pre-checks and prediction, before the extend
    pass, returning go and the worst case and weekly cost (arithmetic in d).
  - B2: `regate` receives the per-file demotions and returns the re-gated worst case, which the walk's charge uses; a
    test that a lower re-gated worst case ends a batch as budget.
  - W3: the extend pass is charged BEFORE it is sent (its PROVED-short count checked against the worst case), unasked
    names refunded.
  - W4: the extend pass comes after today's pre-checks (overPlan, priorStop, allowance, manifest over).
  - W5: a seal item copies its piece (Buffer.from), so a held closure never keeps a whole file's buffer alive; the test
    counts retained bytes, not piece lengths.
  - W6: the run's bucket is seeded from the extend pass's bucketPrefix before the first storeBatch.
  - W9: every ending after the extend pass is a pool ending with fallThrough, throws included (a throwing regate, a
    seal), and the snapshot's own endings (newPeriod, tooManyPieces, the estimate backstop) too.
  - W10: every pool ending carries the run's pool bucketPrefix; state.bucket stays the weekly index's.
  - storeBatch's ctx.demotedBefore (c2a round 9 N1), floorMs = ctxManifestLock for both extendPass and storeBatch,
    the real pool key length charged into the estimate, input.index, lastSealed and handover refused in pool mode,
    regate given null remaining when the pass sent nothing, noManifest with fallThrough.
- c3: the manifest, uploadManifest's floor, /manifest-pool, the stat cache WRITES after a completed run.
- d: the probe, the gate arithmetic, the run marks, accessFaultSince, pool-off, the fill.

## Decided
- D1 (plan review 1, B1 and W11): split c2 into c2b, c2c and c3 as above. Rejected: one c2b with hooks, which the
  review showed could not price a demotion or gate before spending.
- D2: the scan rules hash is computed at run time from the shipped source files, not at build time. The app runs these
  files as they are on disk, so their bytes are the build. Weakest premise: a packaged build that bundles or minifies
  the engine would hash the bundle; today it does not (the engine ships as files).
- D3: the known-secrets signature is an HMAC under the pool key of secretmask's existing sha256 of the sorted set, so
  no digest of secret values is ever stored or returned.

## Checks to write
- Listing: mtimeNs and ctimeNs equal the lstat's, as decimal strings.
- Scan key: changes with keepKeys (order included), lineBlocks, maxText, the known-secrets set and a scan source byte
  (the hash function takes its file list, so a test feeds a changed copy); the same for the same inputs. knownSecretsTag
  equals HMAC-SHA256(key, set signature), differs from the signature and between two keys, and is null with no set
  loaded (then no entry). The scan-rules list equals an independently computed require closure.
- Entries: for each stored file `names[i] === chunkName(poolNamingKey, piece i)`, a repeated piece included; its
  sealedBytes equals the sum of real seal lengths, with pieces around the 4096 frame floor and across a Padme step; each
  listed deterministic skip writes SKIPPED; each other skip, scanFile's catch-all included, writes none; a set reloaded
  mid-file (a lineBlocks file over maxText, between blocks) writes none; a throw in entry building (a test seam on the
  entry builder) drops statEntries and a weekly backup still completes.
- The exact set of expected paths has an entry (so a builder that drops every entry fails).
- statEntries on the stored, unchanged, failed and thrown answers; stripped from runBackup's result.
- Prediction: a match predicts its names, including names with no table entry (which make allProved false); each of
  size, mtimeNs, ctimeNs, ino, scanKey different predicts none; SKIPPED predicts at no cost; allProved and shortNames
  against PROVED, short-PROVED and CANDIDATE names; the deadline ends it; a file not in the table predicts none.
- Without poolNamingKey nothing changes (the existing suites, and no statEntries on the answer).

## Review log
- Plan round 1 (opus, first draft, 7478bb56bd): 2 BLOCKER, 9 WARNING, 0 CONVENTION, 8 NIT. Led to the split (D1); the
  pool-mode findings are carried to c2c above; W7 (per-file scan key) and W8 (a name with no table entry predicts
  nothing) and W11 (entries from the walk) are this slice. N12 (BATCH_BYTES is 64 MiB) noted for c2c.
- Plan round 2 (sonnet, 6b734f951d): 1 BLOCKER, 12 WARNING, 0 CONVENTION, 4 NIT, all folded: predicted names are the
  entry's whatever the table holds (B1, the parent's "UNKNOWN names" is an entry with no names); keepKeys unsorted;
  scanFile's catch-all and every unlisted reason write no entry; a null known-secrets tag writes none; the scan rules
  hash at module load over a stated require closure, tested; statEntries on state, on every answer, stripped by
  backuprun; prediction returns chunks, sealedBytes, allProved and shortNames, yields every 2,000 files, has a
  deadline; tests rewritten so each can fail (pool names per piece, HMAC equality, the exact path set); NITs: Padme
  boundaries, the seams, table.peek, the wording of who calls the prediction.
