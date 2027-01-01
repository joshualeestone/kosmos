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
   - the SCAN RULES HASH: sha256 over the Node version (process.versions.node, D2; plan review 16 N4) and the SOURCE
     HASHES of an EXPLICIT list of modules: backupscan.js, backuppdf.js,
     backupoffice.js, backupformat.js (chunking, chunkName, padme, MIN_FRAME: pieces, names and sealed sizes),
     secretmask.js, knownsecrets.js and backupsnapshot.js (keptKeys, scanLineBlocks, the cut, the twice-size skip).
     Each of those modules records its OWN source hash when it loads (one line at its top: sha256 of its own file read
     at that moment, inside a try; a failure records null), so the hash describes the code actually running, whichever
     loaded first and whenever an update replaced the files on disk (plan review 3 W1: secretmask loads at board start,
     backupsnapshot at the first backup, backuppdf on first use, so one read at any single moment could describe code
     that is not loaded). A module not loaded yet when a scan key is taken is required first, so its hash exists. Any
     null makes every entry unwritten. A test asserts the list holds every engine module that ANY of the seven
     listed modules requires directly, apart from an exempt list in the test, each line naming why that module cannot
     change stored bytes, names or sealed sizes (hpke.js among them: its encapsulation is the fixed 32 bytes in
     sealedSizeOf, which a real seal's length checks) (the closure of every local require reached 290 files, so it is not used: plan
     review 3 B2). Cost, stated: a build that changes one listed module unpredicts every entry once.
3. ENTRY BUILDING, when poolNamingKey is given (weekly or pool, every run that names pool chunks):
   - a stored file: `{ path, size, mtimeNs, ctimeNs, ino, scanKey, chunks, sealedBytes, names }`, where size is the
     LISTED size (the lstat's, f.size), never the stored copy's length (entry.size is the redacted or cut length), and ino
     is String(f.ino), the same forms prediction compares (a round-trip test below). names are the file's pool
     names in order (a per-file array beside `names`, review 17 of the parent). sealedBytes sums, for every piece,
     reused or not, a new backupformat export `sealedSizeOf(n) = 4 + 32 + frameSize(n) + 16`, checked against a real
     seal's length in a test.
   - a deterministic skip, ONLY for reasons decided by the content's size or shape with no work that can fail
     transiently (plan review 3 B3: the scanners' own catches turn a failed inflate or allocation into a refusal):
     scanFile's compressed verdict, and the walk's text over maxText, a line too long, a copy over twice the size, a
     keepKeys file whose parse succeeds and is not an object, or fails with a SyntaxError (any other throw there is
     transient), a lineBlocks file with no whole line yet: `{ ..., skipped: true }`. Each is marked by an explicit
     VERDICT FIELD from the code that decides it, never by matching the person-facing why: scanFile's answer carries
     `verdict: 'compressed'` on its compressed refusal only, scanLineBlocks' carries `verdict: 'lineTooLong'`, and the
     walk's own skips set the mark where they are made; the path goes into a run-local set (plan review 5 W2: every
     scanner refusal reaches the walk through one shared skip line). The skip RECORD is unchanged (it goes into the
     sealed manifest, skippedList and contentHash), so a weekly run without poolNamingKey is byte for byte as today.
   - every other skip, EVERY refusal from scanFile and the PDF and office scanners included, and grew, unreadable,
     replaced, over maxFile: no entry. Such a file stays unpredicted (its upper bound), never a wrong zero.
   - the racy rule and the tag plus build-count compare apply to a SKIPPED entry exactly as to a stored one, made
     at the moment the file is marked SKIPPED ("push time" for a skip is that moment): a SKIPPED entry predicts zero
     cost, so a racy skip or a skip reached under a mixed set would under-count (plan review 20 W1).
   - the tag, the build count and readStartMs are all read ONCE, when the file's read begins (so the SKIPPED
     verdicts decided before any scan, at backupsnapshot.js:1048, :1054-1055 and :1062 (:1046 is the 'it grew' skip, which writes no
     entry; plan review 20 N1), take the same values; plan
     review 19 N3), and scanRulesHash() is called once per run before the walk, the null rule unchanged (plan review 19
     N4). The scan key is built from that tag, never one read later (plan review 18 W1); no
     entry unless the known-secrets signature read before the scan and again at push time (after the piece loop and
     any mid-file flush, so a reload in the piece loop counts too) is the same AND secretmask's
     rebuild count (indexBuilds, read through a NEW production getter knownSetBuilds(); plan review 13 W1 reverses plan
     review 10 N2: fragmentIndexStats is a test-only seam in TRIAGED_5548 at engine.reachable.test.js:548, and the
     test at :807 goes red once production calls it) is
     the same: the tag alone is an ABA
     check, and a set that goes A, B, A (or a build that throws and leaves a half-built index) inside one lineBlocks
     file would pass it (plan review 9 W3).
   - a stored file's entry is PUSHED beside `files.push(entry)`, after the tooManyPieces check, never during the piece
     loop, so a flush that fails mid-file leaves no entry for that file.
   - the per-piece work reuses the ONE `chunkName(poolNamingKey, piece)` the walk already computes for poolNames
     (backupsnapshot.js:1078): one HMAC and one string per piece feed both (plan review 11 N3). That chunkName call stays OUTSIDE the new
     try, where it is today, so a throw there still fails the run and poolNames is never partial; only the entry's own
     work (its names array and sealed sizes) is inside the try (plan review 12 N3).
   - the entry's own per-piece work (its names array and the sealed size of each piece, inside the piece loop at
     backupsnapshot.js:1072-1091 at 9fe6d7d59a; plan review 14 N1, 15 N1) runs in its own try: a throw sets the run's dropped flag and the walk goes on, so it never reaches takeSnapshot's
     catch (plan review 3 W2). Memory: one entry per stored or skipped file, up to MAX_FILES (500,000); one scan key
     string per distinct input tuple (most files under a root share one) and the listing's own mtimeNs and ctimeNs
     strings reused; measured at MAX_FILES during the build and recorded here, with a CEILING: over 512 MiB of
     entries at MAX_FILES sends the design back to plan review before the PR (plan review 21 N3) (plan review 5 W5).
     MEASURED 12-31 (Node 26.8.1, --expose-gc, heap after gc, entries built through statEntryOf with one shared scan key
     and distinct stamp, ino and name strings): 500,000 entries take 244.8 MiB with one name each and 328.4 MiB with
     three, under the 512 MiB ceiling. Path strings are counted in full here; the walk shares them with the listing.
   - RACY STAT (plan review 5 N1, git's racy-clean rule): an entry is written only when BOTH mtimeNs and ctimeNs are
     before readStartMs - RACY_MARGIN_MS (a named constant, 2000, with a doc comment: git's racy-clean margin covers
     a 2 s mtime granularity; plan review 21 C1). A non-finite readStartMs (NaN, Infinity) writes no entry for THAT
     file, checked before the BigInt compare, never a throw that drops the run (plan review 21 N2). The compare is done in BigInt (`BigInt(mtimeNs) < BigInt(Math.floor(readStartMs) - RACY_MARGIN_MS) * 1000000n`, floored so a
     fractional injected clock cannot throw inside entry building and drop the run; plan review 9 N3; the
     stamps are nanosecond decimal strings and readStartMs is milliseconds; plan review 7 N1), where readStartMs is read from `deps.statClock` (the real wall clock by default, never
     deps.now, which tests fake) when the file's read begins. A stamp in the future fails the same test. Tests pass a
     statClock far ahead so a freshly written tree is not racy, and a statClock at the file's own stamp for the racy case.
   - every entry passes the table's statEntryOf (the entry the table will accept); one that does not is dropped.
   Kept on takeSnapshot's `state` object (so its catch sees them too) and returned as `statEntries` on EVERY answer
   when a VALID poolNamingKey is given (the fail for a key that is not a 32-byte Buffer, backupsnapshot.js:795,
   carries no statEntries: there is no key to name with; plan review 11 N4): the stored-manifest answer, the unchanged answer, every fail, and a thrown run (poolNames
   today rides only the stored answer, backupsnapshot.js:1189 at 9fe6d7d59a). ANY throw while building entries drops them all and
   never the backup (a catch around each file's entry building; the answer then OMITS statEntries and carries
   `statEntriesDropped: true`, so c3 tells a dropped run from one with no files, which carries `statEntries: []`). takeSnapshot sets state.statEntries = [] BEFORE rootsOf, testing isKey32((input || {}).poolNamingKey) itself (a null input must still answer a fail; plan review 19 N1) (the roots
   fail at backupsnapshot.js:793 returns before the key check at :795; plan review 15 N2), so a fail before the walk
   (roots, overPlan, priorStop) also carries [], so c3 cannot
   tell "never walked" from "walked nothing"; that is harmless because c3 writes stat entries only after a completed
   manifest (plan review 13 N4).
   backuprun's stripState removes statEntries (and statEntriesDropped) from runBackup's result as it removes poolNames
   (backuprun.js:175-180), with a test: production already passes poolNamingKey when the switch is on (:270).
4. PREDICTION, `predictFiles(listedFiles, table, { tag, rulesHash, maxText, floorMs, nowMs, deadlineMs, now })`
   exported from a new module engine/backuppoolpredict.js, which also holds and exports scanKeyOf (plan review 7 W3);
   backupsnapshot requires it for the entry builder. backuppoolpredict requires neither backuppooltable nor
   backupstate at top level (plan review 19 W1). It builds each file's scan key ITSELF with the same exported
   `scanKeyOf(f, { tag, rulesHash, maxText })` the entry builder uses, reading keepKeys and lineBlocks from the LISTED
   FILE (f.keepKeys, f.lineBlocks, which listRoots already sets), never from a root config, whose keepKeys are keyed by
   the path within the root while f.path carries the root name (plan review 6 W3), so prediction and entries cannot
   form the key differently and no caller can hand it a live tag (plan review 5 W4). now is the deadline's clock
   (default Date.now). tag is read ONCE by the caller; nowMs is one number fixed by the caller, so a lock
   cannot read short before a yield and lapsed after it.
   A listed file's stat entry PREDICTS when size, mtimeNs, ctimeNs, ino (compared as decimal strings) and its scan key
   all match; a file with no entry, or any field different, is unpredicted. Residual, stated: dev is not compared
   (readListed identifies a file by dev and ino), so after a root moves volume the same path could in principle match;
   it would need size, ino and both nanosecond stamps equal too, which is not practical (plan review 17 N4). The predicted names are the entry's names
   whatever the table holds for them: a weekly run records names it never sealed, and those cost today's cost in the
   gate, never nothing (parent 1 and 2e; plan review 2 B1).
   Per file it returns `{ path, predicted, skipped, chunks, sealedBytes, names, allProved, shortNames }`:
   - an UNPREDICTED row is `{ path, predicted: false, skipped: false, chunks: null, sealedBytes: null, names: null,
     allProved: false, shortNames: [] }`, so no caller can read it as free (`[].every` is true; plan review 10 W2);
   - allProved is true only when every name has a PROVED table entry whose lock is AFTER nowMs (a lapsed lock costs
     today's cost, parent 2e; plan review 3 B4);
   - shortNames are the distinct names whose lock is in (nowMs, floorMs), each one extend; a lock at or before nowMs is
     lapsed (not proved), so no name is both;
   - chunks and sealedBytes are the entry's, which the gate needs for known cost;
   - a SKIPPED entry predicts with chunks 0, sealedBytes 0, names [], allProved true.
   The answer on success is `{ ok: true, files, names }`: files the per-file rows above in listing order, names the
   distinct predicted names (plan review 9 N5). Names are read with a new synchronous `table.peek(name)` and stat entries with
   `table.statOf(path)`. Both apply the same refusals as the table's serial jobs (unsettled, stale, broken) and THROW
   while a table job is PENDING, by a counter the table raises when a job is queued and lowers INSIDE the job, never
   in a later .then (plan review 6 W2: the queue map's entry outlives an awaited job by a turn, so a test on it would
   throw right after `await table.demote(...)`). This catches a job queued during a yield; one that starts and
   finishes within a single yield is not seen, which is safe while c2c runs no concurrent table writer (stated, not
   claimed as a guarantee). predictFiles CATCHES every throw (a busy, stale, unsettled or broken table, or any other)
   and answers `{ ok: false, why: 'table' }`; it yields (PREDICT_YIELD_FILES = 2000 and PREDICT_YIELD_NAMES = 5000, named constants with doc comments that the
   tests import; plan review 21 C1) (a macrotask turn, `await new Promise((r) => setImmediate(r))`, as backupsnapshot's yielder does, never a
   microtask; plan review 13 W2) every 2,000 files or every 5,000 names peeked, whichever comes first (the parent asks for a yield every
   few thousand lines or names; 2,000 large files can hold far more names; plan review 7 N3), and answers `{ ok: false, why: 'deadline' }`
   when now() passes deadlineMs, read at entry and at every yield (plan review 11 N1) (parent 1: bounded work, a
   wall-clock deadline). It never throws. A null tag or rulesHash makes scanKeyOf answer null, and predictFiles then
   answers every file unpredicted without calling statOf (plan review 11 N2).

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
  - a known-secrets reload between prediction and the walk: the caller's tag is predictFiles' input, and a file whose
    walk-time tag differs from it is a demotion the re-gate charges (plan review 3 W4, 5 W4).
  - storeBatch's ctx.demotedBefore (c2a round 9 N1), floorMs = ctxManifestLock for both extendPass and storeBatch,
    the real pool key length charged into the estimate, input.index, lastSealed and handover refused in pool mode,
    regate given null remaining when the pass sent nothing, noManifest with fallThrough.
- c3: the manifest, uploadManifest's floor, /manifest-pool, the stat cache WRITES after a completed run.
- d: the probe, the gate arithmetic, the run marks, accessFaultSince, pool-off, the fill.

## Decided
- D1 (plan review 1, B1 and W11): split c2 into c2b, c2c and c3 as above. Rejected: one c2b with hooks, which the
  review showed could not price a demotion or gate before spending.
- D2: the scan rules hash is computed at run time from the shipped source files, not at build time as the parent
  (section 1) says: a DEPARTURE from the parent, made because each module's own load-time hash describes the code that
  runs, which a build-time hash cannot (an in-place update). The app runs these
  files as they are on disk, so their bytes are the build. Weakest premise: a packaged build that bundles or minifies
  the engine would hash the bundle; today it does not (the engine ships as files). The rules hash also carries
  process.versions.node (built; plan review 15 N3a), since the scanners rely on V8 regex and zlib behaviour a Node
  upgrade can change. Residual, stated: record() reads a file after Node compiled it, and the first record wins, so an
  update landing between the compile and the read, or a module reloaded after a failed first load and an update,
  records bytes that are not the running code (plan review 15 N3b); c2c's demotions bound the cost.
- D3: the known-secrets signature is an HMAC under the pool key, over a fixed domain label then secretmask's existing
  sha256 of the sorted set (plan review 5 N8; plan review 9 N1: chunkName is a plain HMAC of the chunk's bytes, so an
  equal pool name needs a chunk that is exactly the label followed by the set digest, and the tag is never stored bare,
  only inside the sha256 scan key), so no digest of secret values is ever stored or returned. The pool naming key enters
  the scan key ONLY through this tag, which is why a new pool key unpredicts every entry (plan review 9 N6).
- D4: every scanner refusal other than the two verdict-marked ones (scanFile's 'compressed', scanLineBlocks'
  'lineTooLong', which write SKIPPED; plan review 9 N2) writes NO entry, a second DEPARTURE from the parent (section 1 says scanFile's "compressed or
  refused" file writes SKIPPED), on the safe side: a refusal can come from a transient failure inside a scanner's own
  catch (plan review 3 B3), and an unpredicted file costs its upper bound, never a wrong zero. A THIRD departure from
  the same parent sentence: its "keepKeys file that could not be read" (SKIPPED) is narrowed (enforced: keptKeys, backupsnapshot.js:381-387, returns the same null for every parse throw and a
  non-object, so a new `keptKeysVerdict(buf, keys)` REPLACES it (its only caller is the
  walk, backupsnapshot.js:1054, and it is not exported; plan review 14 N2) and answers { kept } | { kind: 'notObject' } (a
  SyntaxError or a non-object) | { kind: 'unread' } (any other throw); the backup's own skip is unchanged for both whys,
  and only 'notObject' writes SKIPPED; plan review 11 W1) to a parse that fails
  with a SyntaxError or gives a non-object; any other throw writes no entry, for the same reason (plan review 7 N4). (Moved here from the Review log, plan review 10 N5.)
- D5: the require test covers the DIRECT requires of the listed modules, not every file they reach as the parent
  (section 1) says: a DEPARTURE, because the closure of every local require reached 290 files (plan review 3 B2), so a
  hash over it would unpredict every entry at nearly every build. Weakest premise: a module two requires away that
  decides stored bytes is missed; the exempt list's per-line reasons are where a reviewer catches that (plan review 10 N3).
- D6: two more cases write NO entry where the parent (section 1) writes every listed file's entry: a racy stat and a
  known-secrets rebuild during the file's scan. A DEPARTURE on the safe side (an unpredicted file costs its upper
  bound). Weakest premise: the 2 s racy margin assumes the filesystem's mtime granularity is 2 s or finer (plan
  review 13 N1), and that statClock (Date.now) and the file stamps share one clock: a network volume whose server clock
  runs BEHIND makes a fresh stamp look old (a residual; a server clock ahead only refuses more, as a future stamp;
  plan review 19 N5).
- D7: names with no table entry are PREDICTED (the entry's names whatever the table holds), where parent 2d says
  "UNKNOWN names predict nothing": the plan reads that line through parent section 1 ("a name with no PROVED table
  entry costs today's cost"), so such a name makes allProved false and costs today's cost, never nothing (plan review
  2 B1; named here, plan review 16 N1).

## Checks to write
- Listing: mtimeNs and ctimeNs equal the lstat's, as decimal strings.
- Scan key: changes with keepKeys (order included), lineBlocks, maxText, the known-secrets set and rulesHash (set
  through sourcehash._recorded; plan review 18 N2); the same for the same inputs. knownSecretsTag
  equals HMAC-SHA256(key, domain label + set signature), as D3 states, differs from the signature and between two keys, and is null with no set
  loaded (then no entry). The scan-rules list holds every direct require of the seven modules except
  the test's exempt list; and every exempt name is still a direct require of one of the seven and is not in
  SCAN_RULES_MODULES, so a stale exemption goes red (plan review 15 N4). backuppoolpredict.js is in that exempt list: it shapes the scan key, never stored bytes,
  and a change to it can only unpredict a file (a different key), never store a different one (plan review 7 W3).
- Entries: for each stored file `names[i] === chunkName(poolNamingKey, piece i)`, a repeated piece included; its
  sealedBytes equals the sum of real seal lengths, with pieces around the 4096 frame floor and across a Padme step; each
  listed deterministic skip writes SKIPPED; each other skip, scanFile's catch-all included, writes none; a set reloaded
  mid-file (a lineBlocks file over maxText, between blocks) writes none, through a NAMED seam: the walk's yielder is
  injectable (deps.yielder replaces the FACTORY, default backupsnapshot's yielder, which returns the pause function;
  plan review 18 N3), and the test's yielder reloads the set on the pause just
  before that file's SECOND block (the first pause after a block has been masked; the walk's first pause in a file,
  backupsnapshot.js:1037, comes before the read and the scan, so a reload there tests nothing; plan review 9 W2), and a
  second case (set A loaded BEFORE the run, so the first tag is not null) reloads B and then A across at least two
  pauses between blocks and must still write none (the rebuild count, plan review 9 W3); a CONTROL run of the
  same file with set A loaded and no reload (same statClock) writes its entry (plan review 16 W1); a reload of set B on
  a pause INSIDE the piece loop (after the scan) writes no entry, against the same no-reload control (plan review 18
  W1), so the reload never rests on YIELD_MS timing (plan review 8 N1); a throw in entry building (deps.entryHook, a throw
  point the entry builder calls per file; plan review 15 W1) drops statEntries and a weekly backup still completes.
- The exact set of expected paths has an entry (so a builder that drops every entry fails).
- statEntries on the stored, unchanged, failed (a roots fail included, plan review 15 N2) and thrown answers (the throw forced by deps.uploadChunks throwing, not returning, from flush, since entryHook and
  pieceHook are caught by the entry try; plan review 19 N2); stripped from runBackup's result, and so is
  statEntriesDropped; the drop tests assert `statEntriesDropped === true` on the snapshot answer and its absence from
  runBackup's result (plan review 12 N1).
- Deterministic skips: each catch path in the scanners forced in a test writes no entry, each by a NAMED means (plan
  review 15 W1; the walk destructures scanFile at backupsnapshot.js:54 and backupscan destructures mask at :41, so
  patching an export after load reaches neither): a failed inflate by a real PDF whose FlateDecode stream is corrupt;
  the PDF and office catches by a truncated PDF and a truncated office zip; the catch-all, which no input reaches, by
  deps.scanFile (a wrapper the walk calls, default backupscan.scanFile; it replaces only the non-lineBlocks call at
  backupsnapshot.js:1064, scanLineBlocks at :412 keeps the module-level scanFile; plan review 17 N3) returning that catch's exact answer, plus a direct unit assertion on backupscan that forces the real catch
  (backupscan.js:589-590) with a valid string rel and a real Buffer whose own `subarray` throws (a non-string rel
  never reaches it: pathDecision answers 'unusable path' first; plan review 17 W1) and asserts the answer is exactly
  `{ action: 'skip', why: 'could not be checked' }`, no verdict field (plan review 16 N3); each listed walk skip writes SKIPPED.
- A throw in the piece loop (deps.pieceHook, a throw point called per piece inside the new try; plan review 15 W1) drops statEntries and the backup completes; a flush failing mid-file leaves
  no entry for that file.
- The require test reads SOURCE TEXT with a pattern that also catches double-quoted, template-literal and `../engine/`
  forms of require (plan review 7 N5), so the lazy requires count too: backupscan's backuppdf (a scan-rules module) and
  knownsecrets' store and anthropiccompat. The exempt list holds, each with its reason: sourcehash.js (it decides no
  bytes); store.js and anthropiccompat.js (they only decide WHICH values join the known-secrets set, and the set is in
  the scan key through knownSecretsTag, so a change there already changes the key; plan review 8 N3); hpke.js and
  backuppoolpredict.js as above; and backupsnapshot's other direct requires (plan review 9 W1): backupupload.js
  (MAX_MANIFEST, refusalOf, isKeyEpoch and the upload calls: they move sealed bytes or check the context's epoch, and
  never decide a file's bytes, names or sealed size; plan review 21 N1), backuprestore.js
  (pathProblem and the collision checks decide only WHETHER a path is listed, and an unlisted path has no entry) and
  backupkeys.js (namingKeyId names the key, it never touches a file's bytes, names or sealed size); and
  backuppooltable.js, which backupsnapshot requires LAZILY inside the entry builder for statEntryOf (a top-level
  require would load backupstate and store into dataexport, handoversend, handoverrecv, backupagy and backupsessions,
  which do not load them today; plan review 17 N1) (it only accepts or drops an entry, never changes
  stored bytes, names or sealed sizes; plan review 12 W1). A test requires backupsnapshot and backuppoolpredict in a
  FRESH process and asserts backuppooltable.js, backupstate.js and store.js are not in require.cache, so a later
  top-level require anywhere in that chain goes red (plan review 19 W1).
- knownSecretsTag is null after a build that threw, as before any set; the throw comes from patching knownsecrets'
  exported assignedValue, which setKnownSecrets reads at call time (secretmask.js:93 at 823437ca7d), to throw (plan review 9 N4).
- Scan key: the same set under two pool keys gives two scan keys (plan review 9 N6).
- engine.reachable.test.js EXCUSES predictFiles only (not called until c2c); scanKeyOf is NOT excused, because the c2b
  entry builder calls it (an EXCUSED claim is not re-checked for a gained caller, so a false one would stay; plan review
  7 W3). Its storeBatch line says c2c. sourcehash's test seams `_recorded` and `_pathOf` are listed in SEAMS_5548 under
  engine/sourcehash.js, since only tests use it (plan review 9 W4).
- peek and statOf refuse a stale, unsettled and broken table, each case its own test (unsettled: a path in the
  unsettled set after a write raced past a short deadline, both throw code 'deadline'; plan review 7 W2); an entry statEntryOf rejects is dropped (through a named seam, deps.statEntryOf, default the table's, since no real
  walk builds a rejected entry; plan review 13 N3); a dropped run
  omits statEntries, a run with no files carries []; the deadline through an injected now; keepKeys changed through a
  NAMED root unpredicts.
- A scanner refusal whose why equals a deterministic one is not marked (only the verdict field counts): produced by
  deps.scanFile returning `{ action: 'skip', why: 'compressed content (cannot be scanned)' }` with no verdict, since no
  real refusal shares that why (plan review 15 W1).
- SKIPPED under the same rules (plan review 20 W1): a racy SKIPPED file (a non-lineBlocks text file over maxText,
  the walk skip at backupsnapshot.js:1062, rewritten within 2 s; plan review 22 N1) writes no entry; an A, B, A reload (set A loaded first) that ends in the over-twice-its-size skip
  (backupsnapshot.js:1069; the round 20 review cited :1068, a comment) or a line-length skip writes none; each against a no-reload, non-racy control that writes
  SKIPPED.
- Racy stat: readStartMs is read when the file's read begins: an ADVANCING statClock (at the file's stamp on its
  first call, far ahead on every later call) writes no entry, so a builder that reads it at push time goes red (plan
  review 18 W2). A statClock returning NaN for one file writes no entry for that file while the other files' entries remain and
  statEntriesDropped is absent (plan review 22 N2). A fractional statClock (an old file) still writes its entry, so the floor cannot be dropped (plan review
  12 N2); a file rewritten within 2 seconds of its read writes no entry; a file whose stamp is in the future
  (statClock behind it) writes none (plan review 7 N1); a file whose MTIME is set far in the past with utimes (its
  ctime stays now) writes none with the real statClock, and the control with statClock far ahead writes one, so a
  builder that checks only mtimeNs goes red (plan review 8 W1); and a file whose mtime is set with utimes LATER than
  statClock while its ctime is earlier writes none, so a builder that checks only ctimeNs goes red (plan review 10 N1).
- predictFiles yields, counted as MACROTASK turns by a setImmediate ticker running beside it (so a microtask-only
  yield goes red; plan review 13 W2), against a CONTROL so one unconditional await cannot pass (plan review 9 W5): 5,000 files
  that peek NO names (SKIPPED entries) take more turns than 1,000 such files, so the files trigger alone can go red
  (plan review 10 W1); and 1,000 files holding 8,000 names in all take more turns than
  1,000 files holding 1,000 names, so the names-peeked trigger can go red (plan review 8 W2), and peek and statOf throw while a table job is queued.
- Source hashes: records are keyed by RESOLVED PATH (the code is built and was checked by hand; its control TEST is
  still to be written, plan review 18 N1: a foreign record of backupscan.js made
  before the real load poisoned the old basename-keyed hash to null and leaves the new one a string; plan review 13
  N2); `_recorded` and `_pathOf` go in SEAMS_5548. A temporary module copy with an UNLISTED name, using the same
  recording helper, is loaded, then its file rewritten: its
  recorded hash is still the old bytes'; AND, for a LISTED module, sourcehash's recorded value is set to a known
  value through a test seam and scanRulesHash must equal the hash built from that value and differ from one built
  from the file's bytes on disk (so a scanRulesHash that re-reads files at call time fails; plan review 7 W1); the scan rules hash requires a
  listed module not yet loaded before reading its hash; a null makes no entry.
- Round trip: snapshot a tree with a plain, a redacted, a lineBlocks-cut, a keepKeys and a SKIPPED file, load the
  statEntries into a table, list again: every one predicts (catches a size, ino or scan key formed differently on
  the two sides).
- A manifest skip record is exactly { path, why } with and without poolNamingKey.
- Prediction: a lapsed PROVED lock makes allProved false; a repeated piece is one short name.
- Prediction: a match predicts its names, including names with no table entry (which make allProved false); each of
  size, mtimeNs, ctimeNs, ino, scanKey different, and a file with no entry, gives exactly the unpredicted row above
  (allProved false, cost fields null; plan review 10 W2); SKIPPED predicts at no cost; allProved and shortNames
  against PROVED, short-PROVED and CANDIDATE names; the deadline ends it, with fewer files than one yield step and now already past deadlineMs (so a check only at
  yields goes red; plan review 11 N1); a null tag, and separately a null rulesHash, each give every row
  unpredicted and no statOf call (plan review 22 N4); a deadline that passes AFTER entry (more than 2,000 files,
  now() before deadlineMs at entry and past it at the first yield) answers exactly { ok: false, why: 'deadline' } (plan
  review 14 W2).
- predictFiles' own catch: a broken table, and a table job that does file I/O (addSeal, so it is still pending
  when predictFiles resumes; plan review 22 N3) queued from a setImmediate during a yield, each answer
  exactly { ok: false, why: 'table' } and never throw (plan review 14 W1).
- keepKeys: a test patch of the global JSON.parse that throws a RangeError only for a marker text in the
  keepKeys file (keptKeysVerdict is not exported; plan review 16 N2): the file writes NO entry; the control, malformed JSON, writes
  SKIPPED (plan review 11 W1).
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
- Plan round 3 (opus, f859a106e2): 4 BLOCKER, 4 WARNING, 0 CONVENTION, 5 NIT, all folded: an explicit module list
  with backupformat.js (B1) and no require closure (B2); deterministic skips only for content size or shape, every
  scanner refusal unpredicted (B3); allProved needs every lock after now (B4); each module records its own source hash
  at its own load (W1); a try around the per-piece work (W2); entries pushed beside files.push (W3); the known-secrets
  tag carried to c2c (W4); NITs: peek and statOf named and their rule stated, shortNames distinct, the hash read in a
  try, memory to be measured.
- Plan round 4 (sonnet, 062a10f067): 0 BLOCKER, 5 WARNING, 0 CONVENTION, 3 NIT, all folded: the deterministic mark
  lives in a run-local set, never on the skip record (W1); the known-secrets tag is predictFiles' input (W2); stale
  closure test lines removed (W3); a recorded hash tested to stay put after its file changes (W4); size is the listed
  size, and a round-trip test (W5); NITs: direct requires of all seven, hpke exempt with its reason; lock bounds and the
  SKIPPED shape; keepKeys deterministic only on SyntaxError or a non-object.
- Plan round 5 (opus, fd9eb544dd): 0 BLOCKER, 5 WARNING, 0 CONVENTION, 8 NIT, all folded: the stale [now, floorMs)
  line removed (W1); deterministic skips marked by a verdict field (W2); peek and statOf apply the table's refusals and
  throw while a job is queued (W3); predictFiles builds the scan key itself from an input tag (W4); memory measured at
  MAX_FILES with shared strings (W5); NITs: racy stat, citation, the require test reads source text and exempts
  sourcehash, a tag after a failed build, nowMs a number, a yield test, D2 named as a departure, a domain label in the tag.
- Plan round 6 (sonnet, b9069159ff): 0 BLOCKER, 4 WARNING, 2 CONVENTION, 4 NIT, all folded: racy stat on a named
  injectable clock with future stamps refused (W1); a pending counter lowered inside the job, and predictFiles catches
  every throw (W2); keepKeys and lineBlocks read from the listed file (W3); the stale HMAC check line (W4); D4 names the
  refusal departure (C1); predictFiles and scanKeyOf excused in engine.reachable, its storeBatch line fixed (C2); NITs:
  the yield claim stated as safe-while, a deadline clock, tests for the refusals and the dropped entry, dropped vs [].
- Plan round 7 (opus, 8c98f0b22b): 0 BLOCKER, 3 WARNING, 0 CONVENTION, 5 NIT, all folded: a listed module's recorded
  hash tested through a seam so a call-time read goes red (W1); the unsettled refusal gets its own peek/statOf test
  (W2); scanKeyOf lives in backuppoolpredict.js, exempt from the require test, and only predictFiles is excused (W3);
  NITs: BigInt stamp compare and a future-stamp test, citations at one commit, a yield on names peeked too, the
  keepKeys narrowing named in D4, the require pattern's quote and path forms.
- Plan round 8 (sonnet, a8656f292e): 0 BLOCKER, 2 WARNING, 0 CONVENTION, 3 NIT, all folded: a utimes test so the
  ctimeNs half of the racy rule can go red (W1); a names-peeked yield test (W2); NITs: an injectable yielder as the
  mid-file reload seam, peek and statOf in the table's header (built), the exempt list's reasons for store and
  anthropiccompat.
- Plan round 9 (opus, af74f06e03): 0 BLOCKER, 5 WARNING, 0 CONVENTION, 6 NIT, all folded: backupupload, backuprestore
  and backupkeys exempt with reasons (W1); the mid-file reload on the pause before the second block (W2); the rebuild
  count beside the tag against an A, B, A reload (W3); _recorded in SEAMS_5548 (W4); yield tests against a control (W5);
  NITs: the label claim reworded, D4 names the verdict-marked refusals, a floored BigInt, the assignedValue seam, the
  success answer named, the pool key enters only through the tag and is tested.
- Plan round 10 (sonnet, 823437ca7d): 0 BLOCKER, 2 WARNING, 0 CONVENTION, 5 NIT, all folded: the files yield arm
  uses files that peek no names (W1); the unpredicted row stated and asserted, never free (W2); NITs: a utimes case
  for ctime-only, fragmentIndexStats().builds reused, D5 names the direct-requires departure, the citation at a
  commit, D4 moved to Decided.
- Plan round 11 (opus, 12a19eca6d): 0 BLOCKER, 1 WARNING, 0 CONVENTION, 5 NIT, all folded: keptKeysVerdict enforces
  the keepKeys narrowing, with a RangeError test and a malformed-JSON control (W1); NITs: deadline read at entry and
  every yield, a null tag or rulesHash unpredicts all, one pool name per piece feeds both, the bad-key fail carries
  no statEntries, the duplicate check line merged.
- Plan round 12 (sonnet, 006574d612): 0 BLOCKER, 1 WARNING, 0 CONVENTION, 3 NIT, all folded: backuppooltable.js exempt
  with its reason (W1); NITs: statEntriesDropped asserted and stripped, a fractional statClock case, the shared
  chunkName stays outside the new try so poolNames is never partial.
- Plan round 13 (opus, b8534dc105): 0 BLOCKER, 2 WARNING, 0 CONVENTION, 4 NIT, all folded: a production getter
  knownSetBuilds(), since fragmentIndexStats is a triaged test seam (W1); the yield is a setImmediate turn and the test
  counts macrotask turns (W2); NITs: D6 names the racy and rebuild departures, sourcehash keyed by resolved path
  (built, with a control), a deps.statEntryOf seam, why a pre-walk [] is harmless.
- Plan round 14 (sonnet, a156711ec5): 0 BLOCKER, 2 WARNING, 0 CONVENTION, 2 NIT, all folded: predictFiles' own catch
  tested with a broken table and a job queued mid-yield (W1); a deadline passing after entry (W2); NITs: the try's
  wording matches the chunkName rule, keptKeysVerdict replaces keptKeys.
- Plan round 15 (opus, d0493af062): 0 BLOCKER, 1 WARNING, 0 CONVENTION, 4 NIT, all folded: every seam named
  (deps.scanFile, deps.entryHook, deps.pieceHook, real malformed inputs where they exist) (W1); NITs: the parenthesis,
  statEntries set before rootsOf with a roots-fail case, the Node version in the rules hash and the compile-read
  residual in D2, the exempt list checked for staleness.
- Plan round 16 (sonnet, 6abfd380ab): 0 BLOCKER, 1 WARNING, 0 CONVENTION, 4 NIT, all folded: the reload cases load A
  first, reload across two pauses, and have a no-reload control (W1); NITs: D7 names the UNKNOWN-names reading, the
  JSON.parse patch named, a direct assertion on scanFile's catch-all, the Node version in the section 2 definition.
- Plan round 17 (opus, a43f85fc28): 0 BLOCKER, 1 WARNING, 0 CONVENTION, 4 NIT, all folded: the catch-all is forced by a
  Buffer whose subarray throws, past pathDecision (W1); NITs: backuppooltable required lazily, both sourcehash seams
  named, deps.scanFile covers only :1064, dev named as a residual.
- Plan round 18 (sonnet, 881a849b6c): 0 BLOCKER, 2 WARNING, 0 CONVENTION, 3 NIT, all folded: the scan key uses the
  tag read before the scan and the compare runs again at push time, with a piece-loop reload case (W1); an advancing
  statClock proves readStartMs is read at read start (W2); NITs: the sourcehash control test is still to be written,
  rulesHash named as the scan key input, deps.yielder replaces the factory.
- Plan round 19 (opus, b3c90aa2e1): 0 BLOCKER, 1 WARNING, 0 CONVENTION, 5 NIT, all folded: a fresh-process load test
  keeps backuppooltable, backupstate and store out of backupsnapshot's load (W1); NITs: (input || {}), the thrown
  answer forced by deps.uploadChunks, the tag, build count and readStartMs read once at read start, scanRulesHash once
  per run, the clock-skew residual in D6.
- Plan round 20 (sonnet, 4416774a4b): 0 BLOCKER, 1 WARNING, 0 CONVENTION, 1 NIT, all folded: the racy rule and the
  tag/build compare cover SKIPPED entries, tested with controls (W1); NIT: the no-whole-line skip is :1048.
- Plan round 21 (opus, 3378ccb7e4): 0 BLOCKER, 0 WARNING, 1 CONVENTION, 4 NIT, all folded: named constants
  RACY_MARGIN_MS, PREDICT_YIELD_FILES, PREDICT_YIELD_NAMES and KNOWN_SECRETS_TAG_LABEL (the last built), imported by
  the tests (C1); NITs: isKeyEpoch in backupupload's reason, a non-finite readStartMs writes no entry for that file,
  a memory ceiling, the Decided list in order.
- Plan round 22 (sonnet, 995854f352): 0 BLOCKER, 0 WARNING, 0 CONVENTION, 4 NIT. CONVERGED (no BLOCKER, WARNING or
  CONVENTION). NITs folded: the racy SKIPPED case uses the :1062 walk skip, a NaN statClock case, an I/O job for the
  mid-yield catch, the null rulesHash arm.
- Build 12-31 19:55: keptKeysVerdict answers { kind: 'notObject' | 'unread' }, not { why }: pre-pr's plain-words test
  (web.personalbackup-job-7404.test.js) reads every engine why as person-facing, and neither value ever reaches a person
  (the skip record keeps its own why). Same meaning, another field name.
- Code review round 1 (opus, 7ed595463d): 0 BLOCKER, 5 WARNING, 1 CONVENTION, 2 NIT. Folded so far: W5 (the tag and the
  scan keys cached per known-secrets build, push compares the build count only; the recorded memory measure, one
  shared key, now matches the code), C (stale keptKeys comment), N1 (D4 says kind). W1 to W4 and N2 are tests, next.
- Code review round 2 (sonnet, 6f77f17b8f): 0 BLOCKER, 1 WARNING, 1 CONVENTION, 6 NIT. Folded: W1 (a set rebuilt between
  two files; the never-invalidating cache mutant goes red), C1 (takeSnapshot's contract names statEntries, the dropped flag
  and the seams), N1 (the 2000 ms margin pinned; a 600 ms mutant goes red), N5 (secretmask comments). Left for c2c, where
  predictFiles gets its first caller: N2 (refuse a non-finite nowMs or floorMs), N3 (the listing's stamp strings, about
  57 MiB more at 500,000 files with or without a pool key: measure it in c2c's memory check), N4 (the sourcehash test's probe
  file in engine/), N6 (store the table path instead of hashing per call).
- Code review round 3 (opus, 909aa14a6d): 0 BLOCKER, 0 WARNING, 0 CONVENTION, 2 NIT. CONVERGED. Folded: N1 (the single
  reload now lands before the SECOND block; scanLineBlocks pauses before each block; both comments corrected; the
  no-compare mutant still reds it). N2, a residual added to D6: on a volume whose ctime moves only with mtime (FAT, exFAT,
  some SMB or FUSE mounts), a same-size in-place rewrite that restores mtime (cp -p, touch -r) keeps every stamp and the
  inode, so the file is predicted unchanged. The cost is a wrong ESTIMATE, not lost data (the walk still reads and
  stores it, and c2c's demotions bound the grant), the same residual git accepts; roots are normally on APFS.
