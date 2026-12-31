# kosmos#10544 poolup slice c2b: stat cache entries and prediction (spend nothing)

Parent plan: `.claude/plans/poolup-10544.md` section 1 (STAT CACHE, SCAN KEY) and 2d (PREDICTION). Stacked on c2a
(`poolwalk-10544`, PR #12068). Nothing reads the new output until slice d, and nothing here sends a request.

Plan review round 1 (opus) of the first draft found that one slice could not hold the stat entries, the prediction, the
gate hooks and the pool-mode walk: the gate (2e) needs this run's listing and predictions, which exist only inside
the snapshot, and the stat entries are built by the walk itself. So c2 is now three slices:
- c2b (this): the walk BUILDS each listed file's stat entry, and the snapshot PREDICTS from the table. No spending.
- c2c: pool mode (gate hook before the extend pass, extend pass, re-gate hook with per-file demotions that sets the
  worst case, the walk through storeBatch). Its requirements from that review are listed below so they are not lost.
- c3: the manifest phase, and the stat cache writes after a completed manifest.

## In this slice
1. LISTING: each listed file also keeps `mtimeNs` and `ctimeNs` (decimal strings from the bigint lstat the listing
   already takes) beside ino and size. The listing's other rules are unchanged.
2. SCAN KEY, per file (section 1): sha256 over a fixed JSON array of
   - the root's keepKeys for that file (sorted, or null),
   - the file's lineBlocks flag (`!!f.lineBlocks`),
   - maxText,
   - the KNOWN-SECRETS SIGNATURE in force when that file is masked: HMAC-SHA256 under poolNamingKey of secretmask's
     current set signature (a new export, `knownSecretsTag(key)`; secretmask already keeps a sha256 of the sorted set,
     and only an HMAC of it under the pool key is ever stored, never the digest itself),
   - the SCAN RULES HASH: sha256 of the bytes of the source files that decide the stored bytes (backupscan.js,
     backuppdf.js, backupoffice.js, backupformat.js, secretmask.js, knownsecrets.js and backupsnapshot.js), read once
     per process. A test asserts the list is every engine file scanFile and those modules require (a missing one fails).
3. ENTRY BUILDING, when poolNamingKey is given (weekly or pool, every run that names pool chunks):
   - a stored file: `{ path, size, mtimeNs, ctimeNs, ino, scanKey, chunks, sealedBytes, names }`. names are the file's pool
     names in order (a per-file array beside `names`, review 17 of the parent). sealedBytes sums, for every piece,
     reused or not, a new backupformat export `sealedSizeOf(n) = 4 + 32 + frameSize(n) + 16`, checked against a real
     seal's length in a test.
   - a deterministic skip (scanFile's refusal or compression; the walk's text over maxText, a line too long, a copy over
     twice the size, a keepKeys file that does not read, a lineBlocks file with no whole line yet): `{ ..., skipped: true }`.
   - a transient skip (grew, unreadable, replaced, too large for maxFile): no entry.
   - no entry unless the known-secrets signature read before and after the file's scan is the same.
   - every entry passes the table's statEntryOf (the entry the table will accept); one that does not is dropped.
   Returned as `statEntries` (an array) on every answer, ok or not, beside poolNames. ANY throw while building entries
   drops `statEntries` and never the backup (a catch around each file's entry building, and the run's answer then
   carries `statEntriesDropped: true`).
4. PREDICTION, `predictFiles(listedFiles, table, scanKeyOf)` exported from a new module engine/backuppoolpredict.js:
   for each listed file, its stat entry PREDICTS when size, mtimeNs, ctimeNs, ino (compared as decimal strings) and its
   scan key all match, and every name it lists has a table entry (a name with none predicts nothing for the whole file,
   parent 2d). A SKIPPED entry predicts the file costs nothing and names nothing. Returns per file `{ path, names | null,
   skipped }` and the distinct predicted names, yielding every 50,000 files. Nothing calls it from backuprun yet; c2c
   calls it from inside the snapshot after today's pre-checks.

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
- Scan key: changes with keepKeys, lineBlocks, maxText, the known-secrets set and a scan source byte; the same for the
  same inputs; never contains the plain set signature.
- Entries: a stored file's chunks and names match its manifest entry, its sealedBytes equals the sum of real seal
  lengths of its pieces; each deterministic skip writes SKIPPED; each transient skip writes none; a set reloaded
  mid-file writes none; a throw in entry building drops statEntries and the backup still completes (a weekly run).
- Every entry passes statEntryOf.
- Prediction: a match predicts; each of size, mtimeNs, ctimeNs, ino, scanKey different predicts none; a name with no
  table entry predicts none for the file; SKIPPED predicts nothing at no cost; a file not in the table predicts none.
- Without poolNamingKey nothing changes (the existing suites, and no statEntries on the answer).

## Review log
- Plan round 1 (opus, first draft, 7478bb56bd): 2 BLOCKER, 9 WARNING, 0 CONVENTION, 8 NIT. Led to the split (D1); the
  pool-mode findings are carried to c2c above; W7 (per-file scan key) and W8 (a name with no table entry predicts
  nothing) and W11 (entries from the walk) are this slice. N12 (BATCH_BYTES is 64 MiB) noted for c2c.
