# poolunch-10544: slice c3b of kosmos#10544, the pool run's UNCHANGED answer

**Branch note.** This file is named after the branch (`poolunch-10544`) because the PR gate looks for a plan of that
name. Unlike poolseal2-10544.md it is not a pointer: c3b's sketch in `.claude/plans/poolseal-10544.md` ("## c3b,
sketched", :1786-1798) said c3b would be planned in full after c3a merged, and this is that plan. Where this file and
the sketch differ, this file wins, and the c3b PR adds one line under the sketch's heading saying so (step 9).

Parent plan: `.claude/plans/poolup-10544.md` (VERSION 5.23): P4 (:17-45, an unchanged answer is a successful ending;
THE HASH SEPARATES THE TWO KINDS; a demoted name drops `sealed`, :26-29), section 1 NAME TABLE and STAT CACHE
(:122-190), section 2c (:268-276, "the unchanged skip ... is decided after the walk, just before the seal, and is a
successful ending"), section 5 (:398-423; its ":406-408" is "On an unchanged answer instead: the stat cache alone (the
last completed manifest stays the earlier one)"), Order of work c and d (:432-467), Checks "Review 30" and "Review 31"
(:530-536). Sibling plan: poolseal-10544.md (c3a), its sections 1, 2, 7, 8 and 9 and its rule "Reaching the phase"
(:925). c2c's order premise: poolmode-10544.md :46-50.

Every kosmos citation was read at 826deb601f, and the code is byte for byte the same at every later plan commit of this
branch (they touch only this plan; `git diff --stat 826deb601f 97fafdc65c` names only this file, plan round 6 N1). 826deb601f is rebased onto origin/main fc5b046d91 (c3a3, #12135, merged:
the memoryAt seams and M2a, M2b and M2c), and was re-read there for plan round 3 (W2). Since the old base 9f529a5027
c3a3 changed engine/backupsnapshot.js (lines after the takeSnapshot doc move by 4, after step 7's sealOffThread call by
5, after the `after-manifest-names` seam by 6), engine/backupsnapshot-poolmode2-10544.test.js (M2 appended after C12,
:1466-1660; nothing before it moved), engine/backupupload.js and engine/backuppoollist.js (their memoryAt seams, cited
below at backupupload.js:1261 and backuppoollist.js:85 and read at 826deb601f; plan round 6 N3), poolseal-10544.md and
poolup-10544.md. The unit test file, backuprun.js,
backupstate.js, backuppoolwalk.js, backuppooltable.js, backupformat.js and test-support/poolfake-10544.js are byte for
byte as at 9f529a5027 (`git diff --stat 9f529a5027 826deb601f` names none of them), so their citations stand as read
in rounds 1 and 2; each cited line in the changed files was read again at 826deb601f. c3b keeps c3a3's seam where M2c
pins it (section 4; "Merge order"). c3b sends no relay request and adds none. The relay is read for one call only, "Where the plan and the
code disagree" item 8 (what /manifest-pool records and what a pool grant does to a row), at kosmos-relay origin/main
9bf1829922; no relay change is asked.

## What finished looks like

With `input.pool` given (still only by tests; production passes none until slice d), a pool run given
`input.lastSealed` equal to the pool hash of the manifest it would seal, with no name demoted in the run, answers
`ok: true, unchanged: true` with that hash as `sealedHash`, shaped as the weekly unchanged answer plus a `pool` field
`{ end: 'unchanged', fallThrough: false, reason: null, ... }`, outside the allowlist as `complete` is. It seals nothing,
writes no manifest request reservation, asks no manifest grant, PUTs no manifest, records no pending manifest and sends
no /manifest-pool batch. On that answer it writes only the stat cache into the loaded table (section 7 of c3a, steps 3
and 4; in memory, as c3a does), never the last completed manifest's names. `backupstate.withRun` over the answer keeps
the period's `sealed` as it is. A pool run given any other lastSealed (a weekly hash, a stale hash, none) seals as c3a
does, and a weekly run given a pool hash seals as today. The pool hash covers the period (c3b adds `ctx.period` to
poolContentHash, section 2a), so a pool hash sealed in an earlier period never answers unchanged. With this merged, slice d's switch-on no longer costs one
extra weekly manifest a period on a second pool run (poolseal-10544.md :27-29).

## 1. Where the check sits (the one order)

c3a's manifest phase (backupsnapshot.js:1610-1716) runs steps 1 to 12 (poolseal-10544.md section 1). c3b adds ONE step
between step 3 and step 4, numbered 3b so no c3a step comment or plan reference moves:

1. release `prows` and `vrows` (unchanged);
2. every chunk a file names is in `stored` (:1616, unchanged);
3. the distinct names fit MAX_POOL_PER_MANIFEST (:1620-1621, unchanged);
3b. **NEW.** The pool hash is computed here, once, and the unchanged check runs (section 2 below);
4. a bucket prefix is known (:1623);
5. the pending demotions re-gated, roomLeft first (:1624-1632);
6. the manifest built (:1633-1638); its hash line (:1639) is REMOVED, since step 3b computed `poolHash`;
7. to 12. as c3a.

Why there, and not where the sketch or the code's numbering would put it:
- After step 2: the unchanged answer says every name the earlier manifest named is still on the relay at a lock the
  manifest may name. Step 2 is what proves every chunk a file names is in `stored` this run (PROVED at the floor or
  stored by this run's walk at its own pool key and a lock at or past the floor, :1460-1470, the check at :1465). An
  unchanged answer before it could vouch for a name the run never proved.
- After step 3: step 3 is a fact about the manifest (it could be a valid pool manifest at all). A tree over the cap
  can never have completed a manifest, so no lastSealed can match it; keeping 3 first means no answer of this run,
  ok or not, describes a manifest that could not exist. Unreachable in production (the JSON budget ends such a walk
  first), so it is pinned through the test seam `deps.maxPoolPerManifest`: U5 (d) (plan round 6 N4).
- BEFORE step 4: an unchanged run usually sends no relay request at all (every predicted name PROVED at its lock, the
  pass asks nothing, the walk stores nothing), so no answer names a bucket and `state.pool.bucketPrefix` is only the
  given one (:1050). Step 4 exists because "the manifest goes to the pool chunks' bucket"; an unchanged answer sends no
  manifest. After step 4, a pool input with `bucket: null` would end `weekly` and its fall-through would seal a weekly
  manifest, spending where the right answer spends nothing. Answering with no bucket known is safe because the hash
  already covers the bucket: "A different bucket is a rotation, which changes the key id" (poolseal-10544.md
  :179-180, D1's weakest premise), and the key id is in the hash, so a matching hash names objects under the bucket
  the earlier manifest's run used (N5).
- BEFORE step 5: step 5's roomLeft judges "what this run may still spend and a weekly backup"; an unchanged answer
  spends nothing more and has no fallback, so a `budget` end there would make the fallback spend a weekly manifest.
  Its re-gate prices pending demoted files for the same future spending. Neither applies to an ending that spends
  nothing. The parent's "just before the seal" (2c) is kept in substance: the check is after the walk and before the
  seal, with only guards about the manifest itself between them.

Rejected, with the reason:
- Moving c3a's whole step 6 (the manifest object, `poolObjects`, `memberProof`) up to 3b: it allocates the objects map
  and signs the member proof for runs that end at step 4 or 5, and it moves c3a's section 8 cut points (and c3a3's
  memoryAt seams, which sit in this block). Only the hash is needed early, and the hash reads none of those.
- The check after step 5, as c3a's step numbering would suggest: the budget and re-gate ends above.
- The check after step 6, right at the seal (the parent's words read literally): both ends above, plus step 4.

## 2. Step 3b exactly

```
const poolKeyId = namingKeyIdOf(poolNamingKey);
const hashed = { files, redacted, skipped, skippedNotListed: skippedExtra };
const poolHash = poolContentHash(ctx, memberPk, poolKeyId, hashed);
const last = input.lastSealed;   // read once
if (typeof last === 'string' && last === poolHash && state.pool.demotedNames.size === 0) {
  let statsWritten = true;
  try { poolStatWrites(pin.table, state, listed); } catch { statsWritten = false; }   // c3b step 3b (plan poolunch-10544 section 4)
  return { ok: true, unchanged: true, sealedHash: poolHash, files: files.length, skipped: skipped.length + skippedExtra,
    skippedList: skipped.slice(-SKIPS_REPORTED).reverse(), uploaded, reused, added, bucket: state.bucket,
    pool: { end: 'unchanged', fallThrough: false, reason: null, poolCount: poolList.length, statsWritten } };
}
```

- `pin.table` because the manifest phase's own `table` is bound at step 11 (:1684, `const table = pin.table;`; an
  earlier `table` at :1213 belongs to the walk's `if (poolMode)` block, :1212-1284, and is out of scope by step 3b,
  plan round 4 N1); `listed` and `state` are
  the same values step 12 reads (:1706, :1701). Step 3b adds no memoryAt seam and names no memoryAt (section 4, what
  M2c's naming check :1654-1659 allows).
- The hash is the same value step 6 used to compute: poolContentHash (:979-982) reads only `m.files`, `m.redacted`,
  `m.skipped` and `m.skippedNotListed` plus the key id, `ctx.epoch`, the member key and (after section 2a)
  `ctx.period`, none of which any step between 3b and 6 writes, and step 6's `pm` is built from the same `hashed`
  object (`let pm = Object.assign({ format, takenAt, namingKeyId: poolKeyId, namingKey, objects: poolObjects },
  hashed)`, code round 1 W3), so the hash input and the sealed manifest are one object and cannot disagree. The seal
  writes keys sorted, so the manifest's key order changes nothing; the hash reads the four fields by name. M2c pins
  no line of `pm` (its hand-over pins are the two lines after it), so it stays green. U9 (section 8) is the check with
  `skippedNotListed` above 0. Nothing between 3b and 6 writes them
  (step 4 reads a prefix, step 5 hands the re-gate frozen views of rows, not of `files`). Step 6 keeps
  `namingKeyId: poolKeyId` in `pm` so the two cannot name different key ids, and the ok answer's `sealedHash:
  poolHash` (:1713) is unchanged in text. c3a2's C2 arm (poolmode2 :1063, sealedHash equals poolContentHash over the
  opened manifest) is the guard that the move changed no complete run's hash.
- `demotedNames` is the run's names demoted from PROVED: the pass's (:1263) and every storeBatch answer's `demoted`
  (:1443). The list's demotions come later and cannot happen on this path. A file demoted by the names test (c2c D4,
  `pendingDem`, kind 'names') is NOT a demoted name: its prediction was wrong, no relay object was found missing, and
  this answer's stat writes correct its entry. See "Where the plan and the code disagree", item 4.
- A name the table does not hold as PROVED reaches the walk by one of two paths (storeBatch's classification,
  backuppoolwalk.js:373-379), and neither reaches `demotedNames`:
  - a CANDIDATE (an entry with seals or set-aside seals, :377) is HEADed first (`round`, :363-369); a HEAD answer of
    POSSIBLY ABSENT (:254-256) sends it to a new seal and PUT. This is what an extend or HEAD demotion leaves, and
    also what EVICTION leaves: compact writes an evicted PROVED entry "as applyDemote leaves it (the seals, then the
    proved seal), so a load reads a candidate" (backuppooltable.js:614; parent section 1, :191-192, "Eviction of a
    PROVED entry KEEPS its seal ... as a CANDIDATE"). Eviction also never takes a name of the last completed manifest
    (backuppooltable.js:178), so on a table that completed the earlier manifest its names are not evicted at all;
  - a name with NO entry, or an entry with no seals (:378, `fresh`; what a fresh or reset table holds, a table started
    again under the same pool key after its file was lost) is never HEADed: it goes straight to seal, grant and PUT. With its object absent the PUT answers 200 and the name is
    proved (:319-324), with no POOL_HEAD at all. With its object still there (the ordinary case on a reset table)
    the PUT answers 412, the HEAD after it compares the object only against the seal this run just made (:326,
    :353, :247), finds a mismatch, and the walk ends `rotate`; the run never reaches step 2 or 3b.
  On either path, a name whose object was absent and is PUT again with a 200 answers unchanged. That is the call, not
  an oversight: the re-PUT makes the earlier manifest whole again at its own key, lock and list ("Where the plan and
  the code disagree", item 8, with the evidence; pinned by U7's two arms). The `rotate` end on a reset table with the
  objects present is c2a's behaviour, which c3b leaves alone: no unchanged answer can be reached on it, because the
  walk ends before the manifest phase. It is pinned by c2a's own check (backuppoolwalk-10544.test.js:147-159, "a 200
  matching none ROTATES" on a `newTable()`), so c3b adds no check for it. Out of scope, with its owner: it is c2a's
  walk rule (backuppoolwalk.js:34, from the parent's section 3, :382, "200 matching none: ROTATE"), merged and
  pinned there; c3b changes nothing before step 2, so no slice of this plan reopens it.
- `input.handover` stays refused at input (section 3), so `ho` is always undefined in pool mode and the weekly
  condition's `!ho` has no pool counterpart.
- `last` is read once so the comparison and its type test see one value; no check pins this (take's Object.assign in
  both test files copies a getter's value, so a test cannot hand in a getter), and none is written for it.

## 2a. The pool hash covers the period (plan round 2 W1; the owner's call, planned here, not re-decided)

Why: the weekly hash covers the period in effect, because its naming key is minted per period (backupstate.forPeriod,
backupstate.js:492-502, a new key for a label it has not seen), so last week's weekly hash can never match this week.
The pool hash as c3a2 wrote it covers the epoch, the member key, the pool naming key id (one per EPOCH), files,
redactions and skips (backupsnapshot.js:979-982), so over an unchanged tree it is the same value every week. c3b is
the first slice that compares it; without this change a caller that hands a pool run last week's hash would get
`unchanged` and no manifest for the new week. It costs nothing now: no production pool run exists (backuprun.js
builds no `pool` input, and the fixture grep below finds no stored pool hash), so no stored hash has to migrate.

The change, exactly: poolContentHash (backupsnapshot.js:979-982), its array at :981 becomes
`['pool', String(ctx.epoch), String(ctx.period), pk, poolKeyId, m.files, m.redacted, m.skipped, m.skippedNotListed]`.
The period is its own element, right after the epoch, as a string (the ISO week label, "2027-W01"; `String()` as for
the epoch, so a context with no period hashes the text "undefined" rather than throwing). Every pool run that reaches
step 3b has one: snapshotInner :1056, `if (!ho && !periodsNear(t).has(ctx.period)) return fail(...)`, refuses before
anything is read any context whose period is not this clock's or a neighbour's, and pool mode has no hand-over (`ho`
undefined, section 3), so an undefined period never gets past it. JSON array
elements cannot run into each other, so no separator is needed. contentHash (:971-974) is NOT changed: the weekly
hash and its pinned vector stay as they are. The comment at :975-978 gains "and the period (kosmos#10544 c3b: the pool
naming key lasts an epoch, so without it an unchanged tree would hash the same every week)".

c3a's checks that assert a hash value or compare hashes, each re-read at HEAD:
- C1 (poolmode :1213-1237). :1218 (pool not equal weekly, one key id), :1219, :1220 (stable over two calls), :1221
  (the pool key id covered): each compares two calls over one `ctx`, so each still holds. WEEKLY_VECTOR (:1238,
  asserted at :1217) is contentHash's and is untouched. The variants (:1225-1232): C1's `ctx` (:1214, `{ epoch: '1' }`)
  gains `period: '2027-W01'`, so the period is a real input there; contentHash reads only `ctx.epoch` (:973), so
  WEEKLY_VECTOR still holds, and :1217 is the assert that says so. The variant `['the epoch', { epoch: '2' }, ...]`
  (:1230) becomes `Object.assign({}, ctx, { epoch: '2' })`, so it still changes ONE input. A new variant
  `['the period', Object.assign({}, ctx, { period: '2027-W02' }), pk, m]` is added. Mutant: `String(ctx.period)`
  left out of the array (the new variant red at :1235).
- C2 (poolmode2, the sealedHash arm :1063, and :1064 not the weekly hash): both sides are computed over `k.ctx`, the
  run's own context, so both hold unchanged.
- C13 (poolmode2 :1134-1136): `ok.sealed === rc.sealedHash`, a comparison of the answer with itself through withRun;
  holds unchanged.
No other pool test asserts or compares a pool hash value (grep of both pool files for `sealedHash` and
`poolContentHash`: the lines above, and C1m's lastSealed arm, which this plan removes), except c3a3's M2b (poolmode2
:1554, :1560), which compares whole answers, `sealedHash` included; its three runs share one `k.ctx`, so it holds
(plan round 6 N5).

The new behavioural check is U8 (section 8).

The fixture grep (the weakest premise's fourth part, verified at fd9bf4e422 and run again at 826deb601f, each with a
control that can hit):
- `poolContentHash` is named only in engine/backupsnapshot.js and the two pool test files.
- The only 64-hex string literal in any pool test or fake (backupsnapshot-poolmode, -poolmode2, backuppoolwalk,
  backuppooltable tests, test-support/poolfake-10544.js) is WEEKLY_VECTOR (poolmode :1238), a weekly hash.
- No `.json` file in the repo (node_modules excluded) has a `"sealed":` key: 0 files (control: `"version":` in
  package.json, 1 file). No `.js` file writes `sealed:` or `sealedHash:` as a 64-hex literal: 0 (control: the
  `sealed: 'a'.repeat(64)` form, 1 hit, poolmode2 :1126, a placeholder, not a pool hash).
- backuprun.js builds no `pool:` input: 0 lines (control: backuprun.test.js, 12). Its one pool-mode harness, C33's
  poolTaker (backuprun.test.js :698-716), seeds no period `sealed`: lines 694 to 778 name neither `sealed` nor
  `lastSealed` (control in the same range: `pool: { table`, 1 hit at :705).
- The pool table stores no manifest hash (backuppooltable.js names only seals and `sealedBytes`), and a period's
  `sealed` is written only by withRun from an answer; with no production pool run, every staging `sealed` is a weekly
  hash, which this change does not touch.
So no pool manifest sealed under the old hash exists in the repo or can exist on staging. Outside the repo (a
developer's own state file from a hand-run pool test) cannot be grepped; such a hash would only fail to match, which
costs one extra pool manifest, never a wrong answer.

## 3. The input check

- poolInputProblem (:211-227) stops refusing a string `lastSealed`. The line at :216-217 becomes
  `if (input.handover !== undefined) return 'pool mode takes no hand-over';` with its comment rewritten to "A hand-over
  is never pooled (kosmos#10544 c3b accepts lastSealed: plan poolunch-10544)". The hand-over refusal is the sketch's
  "the hand-over refusal stays".
- No shape check is added for lastSealed: the weekly path takes any string and compares it (:1732), and a value that is
  not a 64-hex hash simply never matches. A pool run that refused a malformed one would end `input` and fall through to
  a weekly run that accepts it, which is the same spending with an extra step.

## 4. The stat cache write, and when it happens

Only on the unchanged answer, in memory on `pin.table`, immediately before the answer is returned, in this order
(c3a section 7 steps 3 and 4, nothing else):
1. unless `state.statEntriesDropped`, `table.setStat(e)` for every `e` of `state.statEntries`, each whole;
2. for each listed file that got no entry this run, the table entry for its path is dropped when its size, mtimeNs,
   ctimeNs or ino differs from the listing (`dropStat`).

Not called on it: `setPending` (nothing is pending: no manifest was PUT), `setManifestNames` (the last completed
manifest is the earlier one, parent section 5; its names are already protected from eviction if its run completed in
this table). Any throw in 1 or 2 is caught: the answer stays `ok: true, unchanged: true` with
`pool.statsWritten: false`, for c3a's reason (a missing entry costs the next run a read and a HEAD, never a wrong
backup; poolseal-10544.md section 7's weakest premise covers a half-written cache).

To keep one copy of the rule, c3b lifts c3a's lines :1701-1710 into a function in backupsnapshot.js,
`poolStatWrites(table, state, listed)` (throws on failure, returns nothing): the entries line (:1701), the setStat
loop (:1702), the drop rule's comment (:1703-1704), set (:1705) and loop (:1706-1710). EXCLUDED from the lift, by line:
:1697 (`let statsWritten = true;`), :1698 (`try {`), :1699 (`table.setManifestNames(poolList);`, which stays in the
complete path only and must never reach the unchanged path, above), :1700 (c3a3's `after-manifest-names` seam, which
M2c pins straight below :1699 and which stays in snapshotInner, where M2a's stack check expects it) and :1711
(`} catch { statsWritten = false; }`). Each caller keeps its own flag, try and catch.

The complete path's lines :1697-1711 become exactly these six (indentation as today; the first four and the last are
today's lines byte for byte, the seam line included):
```
      let statsWritten = true;
      try {
        table.setManifestNames(poolList);
        if (typeof deps.memoryAt === 'function') { try { deps.memoryAt('after-manifest-names'); } catch { /* a reading never stops the run */ } }   // tests only (M2, section 8)
        poolStatWrites(table, state, listed);
      } catch { statsWritten = false; }
```
The same calls in the same order as today: the names, the reading, then the stat writes. The unchanged path (step 3b,
section 2) is the two lines
```
  let statsWritten = true;
  try { poolStatWrites(pin.table, state, listed); } catch { statsWritten = false; }   // c3b step 3b (plan poolunch-10544 section 4)
```
and the function, placed after poolContentHash and before snapshotInner (today's blank line :983), is c3a's body with
only its indentation changed:
```
/* kosmos#10544 c3b (plan poolunch-10544 section 4): a successful pool run's stat cache writes (c3a section 7 steps 3 and
   4), in memory, for the complete and the unchanged ends. Throws on failure; each caller answers statsWritten false. */
function poolStatWrites(table, state, listed) {
  const entries = state.statEntriesDropped || !Array.isArray(state.statEntries) ? [] : state.statEntries;
  for (const e of entries) table.setStat(e);
  // A listed file with no entry this run loses an old entry whose stat differs from the listing; an unchanged one
  // keeps it (a run with no known-secrets tag writes no entries and must not wipe a cache that is still right).
  const entered = new Set(entries.map((e) => e.path));
  for (const f of listed.files) {
    if (entered.has(f.path)) continue;
    const old = table.statOf(f.path);
    if (old && (String(old.size) !== String(f.size) || String(old.mtimeNs) !== String(f.mtimeNs) || String(old.ctimeNs) !== String(f.ctimeNs) || String(old.ino) !== String(f.ino))) table.dropStat(f.path);
  }
}
```
Neither poolStatWrites nor step 3b names memoryAt in code, and the unchanged path adds no seam.

What this does to c3a3's checks (poolmode2, read at 826deb601f), each of which stays green with NO change:
- M2c (:1563-1660). The after-manifest-names row of its site table (:1616) pins `table.setManifestNames(poolList);` as
  the whole code line straight above the seam: still true, since the lift leaves :1699 and :1700 adjacent. `once`
  (:1599-1603, used at :1621) needs exactly one code line with `deps.memoryAt('after-manifest-names')`: still one,
  since step 3b adds none. The canonical-line regex (:1626-1627) reads the seam line, which is unchanged. The naming
  check (:1654-1659) allows in backupsnapshot.js only the three sites and the two hand-over lines: poolStatWrites and
  step 3b name none. The sealOffThread hand-over pin (:1642) reads the two code lines above it (`deps.sealWorkerFile
  ...` and `let sealedP = ...`); the step 6 hash line c3b removes (:1639) is above `let poolSealedHere = null;` and the
  step 7 comment, outside both. So c3b's shape passes M2c, and a lift that dropped the seam, moved it off the line
  below setManifestNames, or put poolStatWrites between the two would go red there.
- M2a (:1511-1562). Its order and count (:1541) and stack check (:1542, `after-manifest-names` in snapshotInner) are
  unchanged: the seam stays in snapshotInner, once. Its position state (:1538, asserted at :1545-1546: the manifest's
  names in the table and NO stat entry for a/1.txt at after-manifest-names) holds because poolStatWrites runs after the
  seam; its premise :1544 (the run writes that entry) holds because poolStatWrites writes it. A lift that called
  poolStatWrites before the seam goes red at :1545-1546.
- M2b (:1554, :1560): the complete answer is the same with or without a hook; the lift changes no answer.

On an UNCHANGED run, no memoryAt reading happens at all: step 3b returns before step 7's sealOffThread
(after-stringify, after-post), before uploadManifest (upload-before-ask, backupupload.js:1261), before sendPoolList
(after-batches, backuppoollist.js:85) and before step 12 (after-manifest-names); the pass and the walk
(backuppoolextend.js, backuppoolwalk.js) name no memoryAt. M2a's assertions do not apply to such a run: its subject is
a complete run, which it asserts (`end complete`, :1540) before the five points, and none of its runs is given a
lastSealed. U6 pins the unchanged case instead (section 8: a recording hook records nothing; its CONTROL records
exactly M2_POINTS).

c3a2's C12 (poolmode2 :1392-1464) pins the complete path's writes, their order and the drop rule, so the lift is covered
where it lands. Not exported (no test needs it by name; the reachability test looks only at exported names).

As c3a: the table file is not written (compaction is d's), and no state file is written by takeSnapshot. Slice d
orders compaction before the state write for this ending too (c3a D8).

## 5. The answer, and how it differs from the weekly unchanged answer

takeSnapshot (:934-966, its doc :812-933) then adds `manifestAsks: 0` (no ask was counted), no `askedAt`, and `statEntries` (or
`statEntriesDropped: true`); poolAnswer (:239-252) merges the pool state. The final answer:

```
{ ok: true, unchanged: true, sealedHash, files, skipped, skippedList, uploaded, reused, added, bucket,
  manifestAsks: 0, statEntries | statEntriesDropped,
  pool: { end: 'unchanged', fallThrough: false, reason: null, poolCount, statsWritten,
          because: undefined, bucketPrefix, charge, demoted: 0 } }
```

poolAnswer change: `moveAll` (:244) gains `&& pool.end !== 'unchanged'`, so the answer keeps its keys at the top and no
`because` is set (D9's reason: backuprun reads `ok === true` at :290, withRun reads `unchanged` and `sealedHash` at
backupstate.js:570, personalbackup reads skipped and skippedList, and under `pool.*` none of them would see them).

The weekly unchanged answer (:1732-1734, then the same takeSnapshot additions) differs in exactly these:
| field | weekly unchanged | pool unchanged |
|---|---|---|
| `sealedHash` | contentHash, weekly naming key id, weekly names | poolContentHash, tagged 'pool', the period, pool key id, pool names |
| `pool` | absent | present, end `unchanged` |
| `uploaded`, `reused` | the walk's counts | always 0 (the pool walk counts neither, c3a D9) |
| `added` | chunks this run stored under the index bucket | always an empty Map (pool mode adds nothing to it) |
| `statEntries` | only with a poolNamingKey | always (pool mode needs the key) |
| the stat cache | not written (slice d writes weekly entries) | written into `pin.table` |
| `pool.bucketPrefix` | absent (no `pool`) | the given prefix, else the first one a relay answer named this run, else null (a `complete` answer always has one, step 4 at :1623; the unchanged answer is checked before step 4, section 1) |
Same keys otherwise, in the same meaning: `ok`, `unchanged`, `files`, `skipped`, `skippedList`, `bucket` (the index's,
`state.bucket`), `manifestAsks` 0, no `manifestKey`, no `askedAt`, no `sealedInProcess`, no `poolNames`.

withRun over it (backupstate.js:537-572, the pacing part :556-571): `manifestAsks` 0 sends nothing to the count and drops nothing; `ok &&
!unchanged` is false, so `sealed` is not replaced; `bucket` is the index's, so it does not drop `sealed`; `added` is
empty, so the index is unchanged. backuprun (:290) counts it as a run that took a snapshot, as it counts the weekly
unchanged answer; stripState (:175-180) drops `statEntries` as for every answer. No production caller passes `pool`
until d, so no production answer carries this shape in c3b.

**The unchanged answer's `pool.bucketPrefix` may be null (plan round 5 W1).** It is the first successful pool ending
that can carry a null prefix: step 4 (:1623) guarantees one on every `complete` answer, and step 3b sits before step 4
on purpose (section 1; item 7). The value is `state.pool.bucketPrefix`, which is the GIVEN prefix (:1050,
`pin.bucket ? pin.bucket.prefix : null`, `pin.bucket` read once by pinOf, :201-209) unless the pass or a storeBatch
answer names one while the run has none (:1261, :1442, adopted only when unset; a different one is a move, :1260,
:1441). **The call: it stays as it is in c3b, no line changes, and slice d reads a null prefix on an unchanged answer as
"no bucket known", never as a bucket change.** The evidence:
- There is no other source for "the period's known prefix" inside takeSnapshot. The pool's known bucket lives in the
  state block's pool field `bucket` ("the pool's bucket path, null until an answer with a URL under this key sets it",
  backupstate.js:23, one of POOL_FIELDS, :261), which is d's to pass in as `input.pool.bucket`; once passed, :1050
  already makes it the answer's prefix. The table stores no bucket (`grep -n bucket engine/backuppooltable.js`: 0
  lines; control, the same grep of backupsnapshot.js: :251, :1050, :1623 and more). So null on an unchanged answer
  means exactly "the caller gave none and no request this run named one", which in d is "the state block has none
  either".
- The rule d needs already exists for the weekly path: withRun drops `sealed` only for a bucket that is a non-null
  string and differs from the period's (backupstate.js:561), because "A null bucket is not 'another bucket'"
  (:111-112). P4's pool-bucket drop (poolup-10544.md :26-28, "the pool bucket changed") is the same comparison for the
  pool's field, so d compares two non-null prefixes.
The checks: U1 pins the given prefix carried (`bucketPrefix: PFX`, with the premise that fakeStore and fakePass answer
`bucketPrefix: null`, poolmode :78, :88, so PFX can only be the given one); U5 (c) pins the null. Mutant, recorded at
step 8: the unchanged answer's `bucketPrefix` forced to null (`state.pool.bucketPrefix = null;` as step 3b's first
line inside its `if`; U1's `pool` deepEqual red).
Rejected: filling the prefix in c3b from somewhere else. The only other bucket the Mac holds for the pool is a pending
manifest's record (`setPending`'s `bucket`, :1685), which names a manifest that did NOT complete and is normally null
by step 3b; reading it would put an unverified prefix on a successful answer. Also rejected: moving step 3b after step
4 so the answer always has a prefix, which ends a no-bucket unchanged run `weekly` and spends a weekly manifest (item 7).
Weakest premise: that d compares prefixes only when both are non-null. If d's write instead copied the answer's
`pool.bucketPrefix` into the state block unconditionally, a null would erase a known bucket, and a compare against the
stored one would read as a change, drop `sealed`, and seal one extra manifest in the period, the very spend this slice
removes. Hence the line under d in "Not in this slice".

## 6. What is spent, and what is not

Spent, as on every pool run and unchanged by c3b: the prediction, the gate and its hooks, the extend pass for PROVED
names whose lock is short, the pass re-gate, and the walk (every listed file read, every name HEADed or stored as the
walk decides), with their charges. The hash can only be known after the walk reads every file, so none of that can be
skipped by this check; see "Not in this slice" for the pass.

Not spent on an unchanged answer (each one asserted by a check in section 8):
- no seal (sealOffThread is not called; the seal worker marker stays absent);
- no `deps.beforeManifest` call, so no manifest request reservation written to disk (backuprun.js:257-266);
- no manifest grant request (MANIFEST_ROUTE; `manifestAsks` 0; `run.charge.bytes` does not move);
- no manifest PUT (the bucket's non-pool PUT count does not move);
- no `table.setPending` call at all (U1 spies on it: 0 calls), no /manifest-pool batch (MANIFEST_POOL_ROUTE), no forced stale pass (/extend after the walk);
- no walk-phase re-gate call at step 5 and no step 5 roomLeft end;
- no `setManifestNames`, and no memoryAt reading (section 4; U6 records none).

Checked against the parent: section 5 "On an unchanged answer instead: the stat cache alone (the last completed
manifest stays the earlier one)"; P4 "(ok with unchanged ..., so no manifest is needed) is a SUCCESSFUL ending ...:
no fall-through"; section 2c "decided after the walk, just before the seal"; #12032's unchanged answer "seals nothing
and asks for no grant" (backupsnapshot.js:968-969). The sketch adds nothing the parent does not (it says "nothing spent on the manifest
yet", which this list makes exact). Nothing here needs the relay's answer. One relay behaviour is relied on, not
by this list but by the call that a re-PUT name still answers unchanged: item 8 of "Where the plan and the code
disagree", read from the relay's code and named in the weakest premise.

## 7. Doc and comment updates in the code (every c3b mention made true)

In engine/backupsnapshot.js:
- :146-150, the pool-mode header comment "Past the refusals every pool answer's sentence is POOL_FALL_BACK ... and only
  POOL_TOP_KEYS stay at the top of the answer": add "except precheck, complete and unchanged (poolAnswer)" (it has been
  short of precheck and complete since c3a2; plan round 5 N2, the same staleness as :237-238 below).
- :216-217, the refusal and its comment "The unchanged answer is c3b's (plan poolseal-10544)" (section 3).
- :815-817, the lastSealed paragraph of takeSnapshot's doc: add "In pool mode the hash is the pool hash
  (poolContentHash, which covers the period, so a hash from another period never matches) and the answer also carries
  `pool` { end: 'unchanged', ... } (kosmos#10544 c3b); a run with a demoted name never answers unchanged." (code
  round 1 N1: it can still end at step 4, 5 or 8 and seal nothing, so "always seals" was not true.)
- :975-978, poolContentHash's comment, and :981, its array: the period added (section 2a).
- :867, "Every answer but a complete one is ok false with a `pool` field" becomes "Every answer but a complete or an
  unchanged one is ok false with a `pool` field" (W7: after c3b the unchanged answer is ok true too).
- :872, the refusal list "a lastSealed or a hand-over given" becomes "a hand-over given".
- :878-881, "with two exceptions: ... precheck ... and the complete answer" becomes three exceptions, adding "and the
  unchanged answer (the manifest phase, below), which keeps the weekly unchanged answer's keys at the top, with end
  unchanged".
- :909-918, the manifest phase paragraph: after "the distinct names fit MAX_POOL_PER_MANIFEST ... (else weekly)" add
  "then, when input.lastSealed equals the pool hash and no name was demoted, the unchanged answer: the stat cache
  written, nothing sealed or asked, pool { end: 'unchanged', fallThrough: false, reason: null, poolCount,
  statsWritten } (c3b)", and, before "Its fall-through ends" (:917), the new sentence "Its successful ends: complete,
  unchanged." (the paragraph lists only the fall-through ends today; plan round 5 N3).
- :928-932, the memoryAt seam list in the "Seams for tests" paragraph: add "a pool run that answers unchanged reads
  none (it ends before the seal, c3b)". A comment, which M2c takes out before it reads code.
- :237-238, poolAnswer's header comment "the allowlist past the refusals (precheck exempt)" becomes "the allowlist past
  the refusals (precheck, complete and unchanged exempt)" (it was already short of `complete` after c3a2; N5 of plan
  round 3).
- :243, poolAnswer's comment "A complete pool run is a stored snapshot (c3a2, D9)" gains "and an unchanged one
  answers as the weekly unchanged one (c3b)".
- :1639 removed and a 3b comment added at the new step, naming this plan.
- poolStatWrites' own header comment (section 4), new.
In engine/backupsnapshot-poolmode-10544.test.js:
- :223-224, C1's comment and arm naming c3a C14's lastSealed arm are removed with the arm (section 8, C1m); :222,
  the general "a refusal keeps its own sentence" assert, stays.
- :1222-1223, "c3b's unchanged check reads this hash" becomes "the unchanged check (c3b, step 3b) reads this hash".
- :1214 (C1's `ctx` gains a period), :1230 (the epoch variant changes one input) and a new period variant (section 2a).
Not a slice mention, so left alone: poolmode2 :465-468, where `c3b` is a local variable name for a second relay.
engine/backuprun.js:178 ("for c3 to write") stays true: c3 now writes them on both successful pool endings.

## 8. Checks to write

### Reaching the check (this slice's form of c3a's "Reaching the phase", poolseal-10544.md :925)
- An arm whose subject is the UNCHANGED answer needs no separate "reached" premise for the check itself, since no other
  site answers `pool.end === 'unchanged'`; it asserts that end first, with `r.pool.because` and the top-level
  `r.because` in the message. It then asserts, before its subject, that the walk ran over the whole tree:
  `r.files === <the tree's file count>` and `r.statEntries.length === <that count>` (a run that stopped early has
  neither), and that its lastSealed came from a priming run that completed: `r1.pool.end === 'complete'` and
  `/^[0-9a-f]{64}$/` on `r1.sealedHash`. An arm whose entries were DROPPED (U2 (a) and (b)) has no `statEntries` key
  (takeSnapshot :963 answers `statEntriesDropped: true` instead), so its whole-tree premise is `r.files === <count>`
  plus `r.statEntriesDropped === true` and `Object.hasOwn(r, 'statEntries') === false`.
- An arm whose subject is "this run SEALED despite a lastSealed" asserts `reached(r)` (manifestAsks >= 1) and
  `r.pool.end === 'complete'` first, since an early end (budget, regate, weekly) also answers "not unchanged". Where
  the point is that the hash MATCHED and something else made it seal (a demotion), it also asserts
  `r.sealedHash === lastSealed`; where the point is that the hash did NOT match, it asserts
  `r.sealedHash !== lastSealed`.
- An arm whose subject is an end BEFORE 3b (none is new here) keeps c3a's rule: exact end and exact sentence.
- Every run given `pool` passes the whole pool form (c3a's rule, poolmode2's `poolForm`, :101); every worst case is set
  through the file's `budget` helper (poolmode :39, poolmode2 :71).

### The checks
Unit file (engine/backupsnapshot-poolmode-10544.test.js), through its `take` with fakeStore, fakePass, fakeManifest,
fakeList and sealMarker (:1310); end-to-end file (engine/backupsnapshot-poolmode2-10544.test.js), through the real pass,
storeBatch, uploadManifest and sendPoolList against test-support/poolfake-10544.js, which needs NO change (an
unchanged run uses only routes it already answers, and the check is that the manifest routes are never called).

- **C1m (unit, migration of C1 :181-236).** The case `['a lastSealed', ...]` (:193) and its sentence assert (:223-224)
  are removed; the refusal sentence the hand-over arm now ends with is `'pool mode takes no hand-over'`, asserted on
  that arm (Reaching: a refusal is asserted by its sentence). New arms after the control: `lastSealed: 'a'.repeat(64)`
  and `lastSealed: 5` each reach the gate (`gated === 1`) and end `complete` (reached). Mutants: the old refusal kept
  (its test is `typeof input.lastSealed === 'string'`, so only the `'a'.repeat(64)` arm ends `input` and goes red; the
  `lastSealed: 5` arm stays green under it, and is there for the no-shape-check rule of section 3, not for this
  mutant); the refusal dropped for a hand-over too (red at that arm's sentence assert, `'pool mode takes no
  hand-over'`: a later refusal could still end it `input`, but never with that sentence; plan round 5 N6. Seen at
  step 8: red one assert earlier, at the arm's `end === 'input'`, since the hand-over run then ends `predict`).
- **U1 (unit): two pool runs over one tree, the second unchanged, nothing asked.** Tree of three text files. Run 1 on
  a fresh table completes (premise). Run 2 on a second fresh table primed with run 1's stat entries except one file's
  (so the write is observable), given `lastSealed: r1.sealedHash`, with fakeManifest, fakeList, sealMarker, a
  counting beforeManifest, a poolRegate that records phases, and a spy on `t2.setPending` that records every argument
  and calls through. Assert: end `unchanged`, `ok` true, `unchanged` true,
  `sealedHash === r1.sealedHash`; `manifestAsks` 0 and no `askedAt` key; fakeManifest, fakeList and beforeManifest
  called 0 times; the seal marker absent; the setPending spy called 0 times (W2: `t2.pending` alone cannot fail, since
  the complete path's `finally` at :1715 also leaves it null); no poolRegate call with phase 'walk' (a premise only,
  NOT a mutant killer: this run has no pending demotion, so step 5 never calls the re-gate even on a sealing path;
  U5 (a) is the live check); `pool` is exactly `{ end:
  'unchanged', fallThrough: false, reason: null, poolCount: <distinct names>, statsWritten: true, because: undefined,
  bucketPrefix: PFX, charge: { objects: 0, bytes: 0 }, demoted: 0 }` (premise for the charge: the gate view's
  `extendNames` is empty, since the primed table proves no name, and fakeStore charges nothing; premise for the
  prefix: PFX is take's given bucket, :135, and fakeStore and fakePass answer `bucketPrefix: null`, :78, :88, so the
  answer carries the GIVEN prefix, section 5's W1 paragraph);
  top-level keys exactly `ok, unchanged, sealedHash, files, skipped, skippedList, uploaded, reused, added, bucket,
  manifestAsks, statEntries, pool`; `Object.hasOwn(r, 'because')` false; `uploaded` and `reused` 0 and `added.size` 0;
  the table: the left-out file's entry now equals its entry in `r.statEntries`, every other entry equal,
  `t2.pending` null, `t2.manifestNames.size` 0. CONTROL in the same test: the same run 2 with
  `lastSealed: 'f'.repeat(64)` reaches the phase and ends `complete` with the seal marker written, and its own
  setPending spy records exactly three calls in order: the record (a non-null object naming the manifest key, :1685),
  null at step 12 (:1696), null again in the `finally` (:1715). So the spy can give the sealing answer.
  Mutants, each red on the U1 assert named: compare against `contentHash(ctx, memberPk, namingKeyId, ...)` (the weekly
  hash, the sketch's named control: end `complete`); the check after step 7 (marker written); after step 9
  (beforeManifest called); after step 10 (fakeManifest called, manifestAsks 1); after step 11 (the setPending spy
  records at least 1 call, the first the record, not 0: a check between :1685 and the `try` records 1, one inside the
  `try` returns through the `finally` at :1715 and records 2, the record then null; N1 of plan round 3); `moveAll` without the `unchanged` exemption (top-level `because` is the fixed
  sentence, `unchanged` under `pool`); `setManifestNames(poolList)` on this path (`manifestNames.size` > 0);
  `poolStatWrites` not called here (the left-out entry missing); the condition reduced to a string test (the CONTROL
  answers unchanged); `statsWritten` missing or hard-coded `false` (`pool` deepEqual); the unchanged answer's
  `bucketPrefix` forced to null (`pool` deepEqual: PFX expected; plan round 5 W1). NOT killed by U1: `statsWritten`
  hard-coded `true`, which U1's expected `true` matches; U2 (c) kills it (W5).
  Seen at step 8: a check moved past step 7 answers `files: files.length`, which step 7 set to 0, so the literal
  placement mutants after steps 9, 10 and 11 go red first at the whole-tree premise (`r.files === 3`), not at the assert
  named. Each was also applied with `files: fileCount` in the moved answer, so the premise passes and the named assert
  must catch it: after step 9 red at beforeManifest, after 10 and 11 (both forms) red at `manifestAsks` 0 (an ask is
  counted at step 10, before any setPending), so the setPending spy is the killer only in reading, not in the run;
  `moveAll` without the exemption goes red first at the whole-tree premise too (`files` moved under `pool`).
- **U2 (unit): the stat cache on unchanged, the two rules and the catch.** Over U1's primed tree, each arm given the
  matching lastSealed and first asserting end `unchanged` and the whole-tree premise (for (a) and (b) the dropped
  form of "Reaching the check": `r.files`, `r.statEntriesDropped === true`, no `statEntries` key): (a) `entryHook`
  recording every path it is called with into `hooked` and throwing on the second file (c3a C12's mechanism,
  poolmode2 :1421-1426) gives, first, `hooked` deepEqual to the first two files in walk order ("premise: the first
  file was entered before the second threw", C12's assert at poolmode2 :1425 copied; plan round 5 W2), then
  `statEntriesDropped: true` (premise), and only then a spied setStat called 0 times. The first premise is what makes
  the mutant below killable: dropEntries (:1374) sets the flag and leaves `state.statEntries` as it stands, so with the
  flag ignored setStat is called only if an entry was pushed before the throw; a tree whose walk order put the
  throwing file first would pass under the mutant; (b) with entries dropped as in (a), a table entry for a listed file whose
  size differs by one is dropped, and one equal to the listing is kept (the drop rule, one field; c3a C12 pins all
  four fields on the shared function); (c) a table whose setStat throws answers `ok` true, `unchanged` true,
  `statsWritten: false`.
  Mutants: the dropped flag ignored ((a) red); dropStat skipped ((b) red); dropStat applied to every file without an
  entry ((b)'s kept entry gone: red); no catch ((c) red: the throw reaches takeSnapshot's catch, which sets `threw`,
  so poolAnswer answers end `threw`, :240, not `unchanged`); `statsWritten` hard-coded `true` ((c) red: it expects
  `false`; W5).
- **U3 (unit): a demoted name seals.** Run 2 as U1's with the matching lastSealed, and (a) fakeStore answering
  `demoted: [<one name of the tree>]` on its batch, (b) fakePass answering `demoted: [<one name>]` over a table that
  predicts and PROVES that name short (so the pass asks it). Each: reached, end `complete`, `sealedHash ===
  r1.sealedHash` (the hash matched; only the demotion decided), `pool.demoted` 1. Mutant: the
  `demotedNames.size === 0` term removed (both answer unchanged: red). The CONTROL is U1 (no demotion, unchanged).
- **U4 (unit): the hash separates the two kinds (c2c's order premise, poolmode-10544.md :46-50, discharged).**
  (a) A weekly run over the tree (C25 :697-709, its weekly stubs :702-703) completes with a hex sealedHash (premise); a pool run
  given it as lastSealed reaches the phase and ends `complete` with a sealedHash different from it. (b) A weekly run
  given the pool run's sealedHash calls its uploadManifest stub once and answers `ok` true without `unchanged`.
  CONTROL for (b): the weekly run given its own sealedHash answers `unchanged: true` with the stub not called, so the
  weekly check is live in that arm. (c) The shape, in this test (N4 of plan round 3: no comparison against another
  test's answer): a pool run given (a)'s pool sealedHash as lastSealed, over a fresh table primed with (a)'s pool run's
  stat entries as U1's is, first asserts end `unchanged` and the whole-tree premise ("Reaching the check"); its
  top-level keys then equal (b)'s CONTROL answer's (the weekly unchanged one, which carries `statEntries` since C25's
  weekly run is given the pool naming key, :702, :707) plus `pool`, exactly. Mutants: the pool check accepting any string ((a) red); a pool answer key added or dropped ((c)
  red). Not a mutant here: the pool block falling through to the weekly check at :1732; the block has no path out
  (every branch returns), and a weekly contentHash over pool names matches no weekly run's hash, so no arm could see
  it; left to review, as c2c's premise said ("or give the pool run its own hash").
- **U5 (unit): the check sits before steps 4 and 5.** Each arm first builds the matching lastSealed from a complete
  run over the same tree (premise). (a) c3a C10's setup (:1277-1307: two files with one content, `batchBytes: 1`,
  a/2.txt's entry given another name, so a names demotion is pending at step 5), copied into U5 as its own `arm`
  closure (C10's is local to C10's test) with the poolRegate that says no at step 5, and run twice in this one test
  (W3 of plan round 3). CONTROL first, the arm with NO lastSealed, asserting C10's own premises on this copy: the
  views' phases exactly `['pass', 'walk']`, `views[1].demoted` exactly `[['a/2.txt', 'names']]`,
  `store.calls.length === 1`, then end `regate` with `pool.because === 'the pool re-gate did not say go'` (so a names
  demotion really was pending at step 5 and the re-gate really can end the run). Then the same arm given the
  lastSealed: end `unchanged`, the views' phases exactly `['pass']` (no 'walk' re-gate call), `store.calls.length ===
  1` (the walk ran its batch), `manifestAsks` 0. The lastSealed comes from the copied setup's go run (`arm(false)`,
  end `complete`, C10's own CONTROL shape). (b) c3a C11's roomLeft arm
  (:1343-1352: a storeBatch figure too small, which ends `budget` with POOL_ROOM_WHY at step 5) given the lastSealed:
  end `unchanged`; the same arm without it still ends `budget` with POOL_ROOM_WHY (CONTROL, asserted in the same
  test). (c) a pool input with `bucket: null` whose fakeStore names no bucket, given the lastSealed: end `unchanged`
  with `pool.bucketPrefix` null; the same arm without lastSealed ends `weekly` with NO_BUCKET_WHY (CONTROL, c3a C16's
  arm). (d) (plan round 6 N4) the three-name tree given the matching lastSealed and `deps.maxPoolPerManifest: 2`: end
  `weekly` with TOO_MANY_POOL_WHY (step 3 first); CONTROL in the same test, the same run at `maxPoolPerManifest: 3`
  answers `unchanged`. (a) also pins `pool.poolCount` (code round 1 W1): its two files have one content, so one name
  (premise `go.r.pool.poolCount === 1`, and `files` is 2), and the unchanged answer's `poolCount` is 1; U1's tree has
  one name per file and cannot tell names from files. Mutants: step 3b (the hash and the check) moved above step 3 ((d) red: it answers unchanged);
  the check after step 5 ((a) and (b) red); after step 4 ((c) red); step 3b's hash computed over `pm`
  after step 6 instead (needs the check after 6: all three red); `&& !pendingDem.length` added to step 3b's condition
  (item 4's rejected design; `pendingDem` is the `let` at :1422, in scope at 3b and still an array there, since step 5
  sets it null at :1632): (a)'s lastSealed arm reaches step 5, the re-gate says no, end `regate`: red (plan round 5
  W3). U5 (a) is the check that pins item 4's call.
- **U9 (unit, code round 1 W2 and W3): unlisted skips.** One file and the C-pre (d) fixture (`deps.fs` lists
  MAX_SKIPPED + 1 unreadable names in a/, zero-padded so one more sorts last and the listed skips stay the same).
  Run 1 completes (premise: `skipped` is MAX_SKIPPED + 1, `skippedList` shorter than it); its sealed manifest opens
  with MAX_SKIPPED listed skips and `skippedNotListed` 1, and its walk-order rebuild (C2's `inOrder`, skips as
  `{ path, why }`) hashes to `r1.sealedHash`. Run 2 on a table primed with run 1's entries, given `r1.sealedHash`:
  unchanged, `skipped` and `skippedList` equal to run 1's. Run 3 with one more unreadable name, given the same hash:
  complete with another hash, the same listed skips and `skippedNotListed` 2. Mutants (round 1 fold): B, C, a 0 in
  `hashed`, a 0 in the hash call only, a 0 in `pm` only; each red here.
  C2 (poolmode2) gains an unchanged arm over its own tree (a/3.txt listed and skipped): `skipped` 1 and
  `skippedList` and `files` equal to the first run's (W2; kills C where `skippedExtra` is 0).
- **U6 (end to end, poolmode2): two pool runs over one tree against the fake relay.** C20's run 1 (:141-160) completes
  (premise, storedOf). Run 2: `primedFrom(r1, t1)` at the real locks, then ONE file's entry left out of t2
  (`t2.dropStat(<that path>)`, premise `t2.statOf(<that path>) === null` before the run; W3: primedFrom writes every
  entry of `r1.statEntries`, :106, so without this the entries would equal r2's with poolStatWrites never called),
  `relayK(b, r1)`, `poolForm(b, t2)`, `lastSealed: r1.sealedHash`, and the worst case through `budget` at exactly what
  the arm charges (`budget((v) => ({ objects: v.extendNames.length, bytes: 2 ** 30 }))`, with the premise
  `extendNames.length === 0` here; N3). Assert end `unchanged`, the whole-tree premise, `routes(c2)` holds no
  MANIFEST_ROUTE, MANIFEST_POOL_ROUTE, GRANT_ROUTE, POOL_HEAD_ROUTE or EXTEND_ROUTE (every name PROVED at its lock:
  nothing sent at all), `puts(b)` and `manifestPuts(b)` unchanged, the left-out file's table entry now deepEquals its
  `r2.statEntries` entry, and every other table entry equals its `r2.statEntries` entry. Then withRun over it (as
  poolmode2 :1134-1138), over a period slot that has NO `sealed` key (`{ label: PERIOD, bucket: 'bucket/', index: new
  Map() }`): the result has no `sealed` key (`Object.hasOwn(out, 'sealed') === false`), `bucket` and the index
  unchanged. This is the form that can fail: with `unchanged` dropped from the answer, withRun's `ok && !unchanged`
  would write `sealed` (backupstate.js:570). A slot starting with `sealed: r1.sealedHash` would read the same either
  way, since the answer's sealedHash is that same value, so it is not used (N5 of plan round 2). And a second
  withRun over a slot whose `sealed` is a DIFFERENT value (`sealed: 'a'.repeat(64)`, premise `'a'.repeat(64) !==
  r2.sealedHash`): the result's `sealed` is still `'a'.repeat(64)`, so an unchanged answer keeps the period's `sealed`
  as the c3b sketch asks (plan round 4 W1); with `unchanged` dropped, withRun would overwrite it with the answer's
  sealedHash and this goes red. Second arm: one name PROVED
  at `FLOOR() - 1`, the same `budget` form (premise `extendNames.length === 1`, so the figure admits exactly the pass's
  one object): exactly one /extend (the pass), still `unchanged`, still no manifest route. CONTROL: run 2 with
  `lastSealed: 'f'.repeat(64)` and `budget((v) => ({ objects: v.extendNames.length, bytes: 2 ** 30 }))` (the bytes
  cover step 8's eight manifest sizes) reaches the phase, ends `complete` and adds exactly one manifest PUT.
  The memory seams (W1 of plan round 3): the first arm's run 2 and the CONTROL's are each given a recording hook,
  `memoryAt: (point) => seen.push(point)` (M2a's form, poolmode2 :1529-1530, through `take`'s deps). The first arm's
  records exactly `[]` (an unchanged run reads no seam, section 4); the CONTROL's records exactly `M2_POINTS`
  (poolmode2 :1500), so the hook is live in this test.
  Mutants: the same as U1's placement mutants through the real uploadManifest (a check after step 10 adds a manifest
  PUT and a MANIFEST_ROUTE: red; a check after step 7 makes the first arm's hook record after-stringify and after-post:
  red); `poolStatWrites` not called on this path (the left-out entry stays null: red);
  `unchanged` dropped from the pool answer (the withRun result gains `sealed`: red). withRun itself is not changed by
  c3b, so no mutant of withRun is claimed.
- **U7 (end to end, poolmode2): a name the table does not hold as PROVED, its object absent and PUT again, still
  answers unchanged, on both of section 2's paths (plan round 1 W1's call, "Where the plan and the code disagree" item
  8).** Run 1 as U6's. Then the object of one name N of the tree is removed from the fake bucket
  (`b.stored.delete(keyOf(N))`, the bucket's own Map, poolfake :68; no poolfake change).
  **Arm (a), the CANDIDATE path** (what a demotion or an eviction leaves, section 2): t2 is `primedFrom(r1, t1)` with
  N turned back into a CANDIDATE carrying its proved seal (`assert.equal(await t2.demote(N), true)` before the run,
  backuppooltable.js:494; compact writes an evicted entry the same way, :614; the run's `demotedNames` is filled only
  by the run's own pass and walk, so it stays empty). Worst case `budget((v) => ({ objects: v.extendNames.length + 1, bytes:
  2 ** 30 }))` (the one PUT; C20's form, poolmode2 :178). Premises before the run: `b.stored.has(keyOf(N))` false,
  `(await t2.entry(N)).proved` null with at least one seal (applyDemote sets `proved = null`, backuppooltable.js:328,
  and entry() copies it as null). Assert: end `unchanged`, the whole-tree premise, `sealedHash ===
  r1.sealedHash`, `pool.demoted === 0`; exactly one POOL_HEAD_ROUTE and one GRANT_ROUTE, `puts(b)` grew by exactly one,
  the PUT of `keyOf(N)`; `b.stored.has(keyOf(N))` true and `Date.parse(b.locks.get(keyOf(N))) >= FLOOR()`; N PROVED
  in t2 at that lock; no MANIFEST_ROUTE, no MANIFEST_POOL_ROUTE, `manifestPuts(b)` unchanged.
  **Arm (b), the no-entry path** (what a fresh or reset table holds for a name, section 2; W2 of plan round 2): t2 is
  `primedFrom(r1, t1)` with N's entry dropped (`assert.equal(await t2.drop(N), true)`, backuppooltable.js:502, then
  the premise `assert.equal(await t2.entry(N), null)`), the same worst case and the same object removed. Assert: end
  `unchanged`, the whole-tree premise, `sealedHash === r1.sealedHash`, `pool.demoted === 0`; ZERO POOL_HEAD_ROUTE (a
  `fresh` name is never HEADed, backuppoolwalk.js:378, :366), exactly one GRANT_ROUTE, `puts(b)` grew by exactly one,
  the PUT of `keyOf(N)`; N PROVED in t2 at a lock at or past `FLOOR()`; no MANIFEST_ROUTE, no MANIFEST_POOL_ROUTE,
  `manifestPuts(b)` unchanged. The zero POOL_HEAD is what tells the two arms apart; arm (a) asserts exactly one.
  Not an arm: the same no-entry table with N's object still present. That run ends `rotate` in the walk (section 2),
  c2a's behaviour, pinned by backuppoolwalk-10544.test.js:147-159 and out of this slice's scope.
  CONTROL for both arms: U6's CONTROL (a non-matching lastSealed seals).
  What it kills: the rejected design of item 8 (a seal forced by "a name PUT this run") is not a hand mutant as
  written, since it needs storeBatch to report its PUT-200s (N4 of plan round 2). Its hand-mutant stand-in for step
  8: `&& state.pool.charge.objects === 0` added to step 3b's condition, which forces a seal whenever the run charged a
  grant object. Arms (a) and (b) both go red (each charges the one PUT: end `complete`, one manifest PUT); U1 stays
  green (charge 0), so the stand-in is told apart from the placement mutants; U6's second arm also goes red, since the
  pass's /extend is charged to `state.pool.charge` (plan round 4 N2, which applied it).
  The placement mutants of U1 turn both arms red as in U6. Neither arm can see a relay that forgets the earlier
  manifest's list row for the key (the fake records no such list for run 1 beyond its own answer); that is the
  weakest premise's third part.
- **U8 (end to end, poolmode2): the hash covers the period; a lastSealed from an earlier period seals (section 2a,
  plan round 2 W1).** Run 1 as U6's completes (premise). Its sealed manifest is opened as C2 does (poolmode2
  :1042-1044, `chunksOf.get(r1).bytes` and `bf.openManifest`) and put in the walk's field order as C2's `inOrder`
  (:1061-1062). PREMISE that the rebuild is exact (a control that can fail):
  `snap.poolContentHash(k.ctx, k.member.pk, om.namingKeyId, inOrder) === r1.sealedHash`. Then `prev` is the same
  call over `Object.assign({}, k.ctx, { period: snap.periodOf(T0 - WEEK) })`: the hash the same tree under the same
  keys would have sealed last week (the pool naming key and the member key are per epoch, so the period is the only
  input that differs). Assert `prev !== r1.sealedHash` (same tree, two periods, two hashes). Run 2 as U6's run 2
  (primed t2, one entry left out, the same budget form) but given `lastSealed: prev`: reached, end `complete`,
  `sealedHash === r1.sealedHash`, `sealedHash !== prev`, and exactly one manifest PUT added. CONTROL: U6's first arm
  (the same run 2 given `r1.sealedHash` answers unchanged). Mutant: `String(ctx.period)` left out of poolContentHash
  (red at `prev !== r1.sealedHash`; with that assert removed, run 2 answers `unchanged`: red at end `complete`).
  Rejected form: running run 1 under last week's clock, which the fake relay cannot serve without a change (its
  grants, manifest key and locks are this period's), against "no change to poolfake-10544.js".
- **Migration, the complete path after the lift.** c3a2's C12 (poolmode2 :1392-1464), C2 (:1005, its sealedHash
  asserts :1063-1064) and C13 (:1134-1136) run unchanged and must stay green: they are the check that
  `poolStatWrites`, the moved hash and the period in it changed nothing a complete run can see. No assertion in them
  changes; C1's changes are in section 2a.
  c3a3's M2a, M2b and M2c (poolmode2 :1511-1562 and :1563-1660) also run unchanged and must stay green, with no
  assertion, pin or site-table row edited (section 4 gives each line they read): M2a's five points once each in order
  (:1541), its stack check (:1542) and its position states (:1538, :1544, :1545-1546: names in the table and no stat
  entry yet at after-manifest-names, the entry written after it); M2b's equal answers (:1554, :1560); M2c's
  after-manifest-names row (:1616, `table.setManifestNames(poolList);` straight above the seam), its once and
  canonical-line checks (:1621, :1626-1627), the hand-over pins (:1641-1651) and the naming check (:1654-1659). If the
  lift needs any of them edited, the lift is wrong, not the check. Mutants, seen red and recorded with the rest (step
  8): the seam dropped from the complete path (M2a :1541 and M2c :1621 red); poolStatWrites put between
  setManifestNames and the seam (M2c :1616 red); poolStatWrites called before setManifestNames (M2a :1545-1546 red, a
  stat entry at after-manifest-names).

Run before each review round: both pool test files, backupsnapshot.test.js (the weekly unchanged check is not touched,
and this is its guard), backuprun.test.js (which passes lastSealed on weekly runs), then `yarn test:pre-pr`.

## 9. The plans (every c3a line naming c3b, made true or updated)

In the c3b PR, in `.claude/plans/poolseal-10544.md` (each an added clause, nothing of c3a's record rewritten):
- :19-21 (the split's c3b bullet): add "planned in full in poolunch-10544.md".
- :27-29 ("d after c3b", "refused at input (`lastSealed` is a string, backupsnapshot.js:206)"): add "(c3b removes that
  refusal, poolunch-10544.md section 3)". The line number in it was already :217, not :206, at c3a2's merge; the added
  clause says so rather than editing the recorded text.
- :31-34 (D10, the split's weakest premise): add the finding that it held in its letter (c3b reads no field c3a's
  answer lacks: the hash inputs and `demotedNames`) but not in spirit: c3b MOVES c3a's hash computation earlier
  (step 3b), a change inside c3a's block, reviewed in c3b.
- :182 ("In c3a nothing compares against it yet (lastSealed refused); c3b does."): add "(step 3b, poolunch-10544.md)".
- :884-885 ("Not in this slice: c3b ..."): left as c3a's record.
- :23-25 ("Reason for this order: c3b's check compares against a pool hash only c3a can produce ..."): left as c3a's
  record; it is true of the order c3a chose, which is what it describes (N6 of plan round 2).
- :17-18 ("`lastSealed` stays REFUSED in pool mode ... (backupsnapshot.js:205-206)") and :864 (D10: "c3a keeps
  lastSealed refused; d after c3b"): left as c3a's record; both are true of c3a, which is what they describe (N4).
- :904 ("c3b only on a pool unchanged"): made true by section 4 here; no edit.
- :1786 (the sketch heading): add one line under it: "Planned in full in poolunch-10544.md; where the two differ, that
  plan wins (its 'Where the plan and the code disagree'; the demotion's reason in the sketch's second bullet is
  restated there, item 4)." It names no line number, since the clauses added above it move the sketch's lines.
- :1845 and :1850 (the review log's round 1 W9 and C2 lines naming c3b): left as the record (N3 of plan round 3;
  `grep -nw c3b .claude/plans/poolseal-10544.md` lists every line this section names, and these two, at 826deb601f).
In `.claude/plans/poolup-10544.md`: :441-444 (Order of work d) stay true ("d comes after c3b"; "c3b only on a pool
unchanged"); no edit.
In `.claude/plans/poolmode-10544.md`: :46-50's order premise is discharged by U4 and the block's structure, and :101's
obligation ("c3, which adds the pool's manifest, ok and unchanged answers, must revisit this list", the allowlist) is
discharged by item 2 of "Where the plan and the code disagree" (plan round 5 N4); no edit to either (they are c2c's
record; this file says so).

## Steps in order (files and functions)

1. engine/backupsnapshot.js `poolInputProblem`: the lastSealed refusal off, the hand-over sentence (section 3).
2. engine/backupsnapshot.js, a new module-level `poolStatWrites(table, state, listed)` with c3a's :1701-1710 body,
   never :1697's flag, :1698's `try`, :1699's setManifestNames, :1700's `after-manifest-names` seam or :1711's catch
   (section 4); `snapshotInner`'s step 12 calls it on the line after the seam, inside its own try, so setManifestNames,
   the seam and the call stay three lines in that order (section 4 quotes them).
3. engine/backupsnapshot.js `poolContentHash`: the period added, and its comment (section 2a). `snapshotInner`: step 3b
   (section 2); step 6 takes `namingKeyId: poolKeyId`, builds `pm` from step 3b's `hashed`, and its hash line goes.
4. engine/backupsnapshot.js `poolAnswer`: `moveAll` exempts `unchanged` (section 5).
5. engine/backupsnapshot.js doc and comments (section 7).
6. engine/backupsnapshot-poolmode-10544.test.js: C1m, C1's period variant and ctx (section 2a), U1 to U5 and U9, the
   :1222 comment.
7. engine/backupsnapshot-poolmode2-10544.test.js: U6, U7 (arms (a) and (b)), U8, and C2's unchanged arm.
8. Each mutant of sections 2a, 5 (the bucketPrefix one) and 8 applied by hand (U5's list includes item 4's rejected
   design, `&& !pendingDem.length`), seen red, reverted; recorded in the PR body with the arm that
   went red. Every one is a hand edit of the code named; the rejected design of item 8 is applied as its U7 stand-in.
9. The plan edits of section 9; `yarn test:pre-pr`; the review loop until a round has no BLOCKER, WARNING or
   CONVENTION; merge through the pool.

## Merge order

c3a3 (#12135) is merged: it is on origin/main at fc5b046d91, and this branch is rebased onto it (read at 826deb601f; the code is byte for byte the same at
every later plan commit, which touch only this plan). c3b
goes second. It keeps c3a3's seams as they are (the `after-manifest-names` seam inside step 12's try, straight after
setManifestNames, section 4), adds no seam, and changes no M2 check; step 3b sits between steps 3 and 4, so no memoryAt
point moves relative to the stringify, post, ask, batches or names it reads. c3a3's M2 figures were taken on runs
given no lastSealed, so c3b does not change them. If main moves again before c3b's PR, the branch rebases and re-runs
both pool files, M2 included.

## Where the plan and the code disagree, and the call

1. **Where the check sits.** The sketch: "After section 2's manifest and hash and BEFORE section 3". The parent:
   "after the walk, just before the seal". c3a's code: step 4 (no bucket, section 4) and step 5 (section 3's re-gate
   and roomLeft) come BEFORE step 6 (section 2's manifest and hash), so the sketch's "after 2, before 3" names no point
   in the code's order. The call: step 3b, the hash alone, after steps 2 and 3 and before 4 (section 1). Rejected:
   building the whole manifest first, and the check after step 5 or at the seal (section 1's reasons).
2. **The allowlist.** The sketch says the answer is "outside the allowlist as `complete` is (D9)"; poolAnswer exempts
   only `precheck` and `complete` by name (:244), so the sketch's shape would have had its keys moved under `pool` and
   its `because` set to the fall-through sentence. The call: exempt `unchanged` by name. Rejected: exempting every
   `ok: true` answer, which would silently exempt any future ok ending.
3. **The answer's pool fields.** The sketch writes `pool: { end: 'unchanged', fallThrough: false, reason: null, ... }`
   and "with statsWritten". The call: exactly complete's pool fields with end `unchanged`: `poolCount` and
   `statsWritten`, then poolAnswer's `because`, `bucketPrefix`, `charge`, `demoted`. Rejected: leaving `poolCount` out
   (d would have to tell the two successful ends apart to read a count it reads on one of them).
4. **Which demotions seal.** The sketch: `state.pool.demotedNames.size === 0`. The parent P4: a run's write drops
   `sealed` "whenever a name of the run was demoted for any reason". c2c's names test also "demotes" a FILE
   (`pendingDem`, kind 'names'), which is not in demotedNames. The call: the sketch's condition; a names-kind file
   demotion does not block the unchanged answer, because no relay object is missing (it is a wrong prediction, fixed by
   this answer's stat writes), and the hash equality already says the file's names are the earlier manifest's.
   Rejected: also requiring `pendingDem` empty, which would make every unchanged run with one stale cache entry seal a
   new manifest and spend a grant for nothing. Pinned by U5 (a): its lastSealed arm has a names demotion pending at
   step 5 and expects `unchanged`, so the rejected design (`&& !pendingDem.length` in step 3b's condition) turns it red
   (`regate`), and step 8 records that mutant (plan round 5 W3).
   The REASON for the demotion term is restated (plan round 1 W1). The sketch's reason, "the earlier manifest named an
   object the relay did not keep" (poolseal-10544.md :1792), does not hold as a reason: by item 8 a missing object
   that the walk re-stores leaves the earlier manifest whole, and a demoted name that a file of this run names
   was re-stored too (step 2 proves every name in `stored` at its own key and the floor, :1460-1470). The pass may also
   demote a predicted name no file of this run ends up naming (a names-test miss); it is not in `stored`, and it still
   blocks unchanged, which costs one extra seal, the safe direction (plan round 6 N5). The term is kept as P4's
   bookkeeping rule instead: "a pool run's write drops `sealed` whenever a name of the run was demoted for any
   reason" (poolup-10544.md :26-27, and Review 31, :534-535). Slice d's state write obeys that rule, so an unchanged
   answer with a demotion would leave the period with no `sealed` and the next run would seal the same manifest
   anyway; sealing now spends the same one manifest a run earlier and leaves `sealed` naming the newest manifest. A
   demotion is also the one case where the relay contradicted a proof this table RECORDED, and the new list
   re-asks the relay's own check over every name (/manifest-pool refuses a batch with a name whose row was not granted
   or extended this week, relay backup.rs:2169-2172), which an unchanged answer never does. A non-PROVED name found
   absent contradicts nothing the table recorded, so it gets no such term (item 8).
5. **"Nothing asked."** The sketch's first check says "nothing asked". The code: the extend pass and the walk run
   before the hash can be known, and may ask (an extend for a short PROVED name). The call: "nothing asked in the
   manifest phase"; U6's first arm asks nothing at all because every lock is long, and its second arm shows the pass's
   one /extend stays while the manifest phase asks nothing. Rejected: skipping the pass on an expected-unchanged run
   (the hash is not known before the walk; "Not in this slice").
6. **The refusal line.** The sketch cites :205-206; at this base it is :216-217, and its one sentence covers both
   lastSealed and the hand-over. The call: split it, keep only the hand-over half with its own sentence (C1m).
7. **Bucket.** The sketch is silent on step 4. c3a's step 4 would end an unchanged run `weekly` whenever the caller gave
   no bucket and nothing answered one, which is the common unchanged case. The call: before step 4 (section 1), with
   U5 (c) pinning it. Rejected: after step 4, which depends on d always passing the state block's bucket.

8. **A re-PUT name that `demotedNames` never sees (plan round 1 W1).** The case: a name the table does not hold as
   PROVED whose object is absent and which the walk PUTs again with a 200, by either of section 2's paths (plan round
   2 W2): a CANDIDATE (a demotion's or an eviction's leftover) is HEADed first and found POSSIBLY ABSENT
   (backuppoolwalk.js:45-48, the code at :256); a name with no entry or no seals (a fresh or reset table) is never
   HEADed and goes straight to its PUT (:378). The same no-entry name with its object still PRESENT does not reach
   this case: the 412's HEAD matches none of this run's seals and the walk ends `rotate` (:247), c2a's behaviour,
   unchanged by c3b and out of its scope (section 2). It is not a demotion from PROVED,
   so `demotedNames` stays empty, the hash matches, and the run answers unchanged. **The call: unchanged is still
   correct there, and no seal is forced.** The evidence, each part read, not assumed:
   - What the manifest names. Each name by its pool key only: step 6 builds `objects[n] = stored[n].key` (:1634-1635),
     and step 2's source, the walk's check, admits only `got.key === poolKeyOf(ctx, it.name)` (:1465), where
     poolKeyOf is `${org}/${member}/${epoch}/pool/${name}` (:188), a function of the context and the name alone. The
     hash covers names, never seals (:979-982). So the earlier manifest names the very key the re-PUT writes.
   - What a restore needs. Restore opens a chunk only through openVerifiedChunk (backupformat.js:184-187): it decrypts
     the object under its name and proves the plaintext matches the name under the manifest's naming key. Seals are
     randomized (parent :129-132: "each seal is randomized ... and any earlier one may be the object S3 holds"), so
     any seal of the same chunk restores; the re-PUT's seal is as good as the lost one.
   - What lock the re-PUT gets. Its grant's lock, and the walk admits it only at `lockedUntilMs >= ctxManifestLock`
     (:1465); ctxManifestLock is manifestLockAt(the context's period) (:1059, :256), one value for every run in a
     period, and a matching lastSealed is the same period's hash because the hash covers the period (section 2a; plan
     round 2 W1 found the earlier reason wrong: backuprun.js:270 keys lastSealed on `askedFor`, which is
     `${k.epoch}:${memberKeyId}`, :240, and names no period; what makes `p.sealed` this period's today is that `p` is
     the per-label slot, backupstate.forPeriod, backupstate.js:492-502). So
     the re-PUT object is locked at least as long as the earlier manifest's own floor. Parent section 1 (:133-134): a
     seal proved by its own PUT's 200 takes that grant's lock.
   - What /manifest-pool recorded. The relay records a manifest's list by POOL KEY, not by row or seal: rows
     `(manifest_key, pool_key)` in `backup_manifest_pool`, inserted by backup_manifest_pool_add (relay db.rs:17268-17301, the insert and the `last_ref_period` move at :17286-17301,
     kosmos-relay origin/main 9bf1829922), which also moves the key's row's `last_ref_period` to the manifest's week
     "so the purge keeps it as long as the week". A pool grant does the same to the key's row (relay backuppool.rs:7-9:
     "Each use in a later week extends its COMPLIANCE lock and moves its row's `last_ref_period` forward"), and the
     purge deletes a pool chunk only once its lock has passed AND every week that could use it is gone (same lines).
     So the earlier manifest's recorded list already names the re-PUT key, and the re-PUT's grant gives its row this
     week. Parent section 5 (:406-408): on an unchanged answer "the last completed manifest stays the earlier one",
     and after the re-PUT that manifest is whole at the same key, lock and purge protection a fresh seal would give.
   Rejected: forcing the seal when a name was PUT this run. With the hash matched, every name of this run is a name
   the earlier manifest named, so the run value would be a count of PUT-200s this run (`run.putNames`, say), and the
   condition `... && putNames === 0`. It buys nothing (the new manifest would name the same keys at the same lock and
   record the same list), it spends a manifest grant of the period's 40 and a pool list of the relay's
   POOL_LISTS_PER_ALLOWANCE (relay backup.rs:2143), and it needs storeBatch to report its PUT-200s, a change to
   backuppoolwalk.js's answer outside this slice. Also rejected: treating every HEAD 404 as a demotion, which has the
   same cost and the same lack of gain. U7 pins the call on both paths (arm (a) the CANDIDATE, arm (b) no entry); the
   rejected design cannot be applied by hand as written, so step 8 uses its stand-in (`&& state.pool.charge.objects
   === 0` in step 3b's condition, section 8 U7), which turns both arms red.
   Premise the call rests on: that the relay records a manifest's pool list by key and that a grant moves that key's
   row forward (read from the relay's code at 9bf1829922, not measured against a deployed relay); stated as the
   weakest premise's third part.
9. **The pool hash and the period (plan round 2 W1; the owner's call).** The code: poolContentHash (:979-982) covers
   no period, and the pool naming key lasts an epoch, so an unchanged tree hashes the same every week and last week's
   hash would answer unchanged this week. The sketch and c3a2 are silent (c3a2 compared the pool hash with nothing).
   **The call: add `String(ctx.period)` to poolContentHash in this PR** (section 2a), with U8 and C1's period variant
   pinning it. Rejected: keeping the hash and checking lastSealed's period separately. The caller passes only the
   hash (backuprun.js:270, `lastSealed: p.sealed`), so a separate check would need a new input field (a
   `lastSealedPeriod`, say) that slice d would have to store and pass beside it, and a caller that passed the hash
   without the field would still get a period-blind answer; folding the period into the hash needs no new field and
   cannot be passed half. Weakest premise: that no pool manifest sealed under the old hash exists anywhere, test
   fixtures and staging included, since any such stored hash would stop matching and cost that period one extra pool
   manifest. Verified at HEAD (section 2a, "The fixture grep"): no fixture, JSON file or literal holds a pool hash,
   backuprun.js builds no pool input, and staging runs no pool run, so the only stored `sealed` values are weekly
   hashes. What would change this call: a pool run that already ran outside tests (a staging switch-on before c3b),
   which the grep of backuprun.js rules out at this base.

## Not in this slice

- Slice d: passing `lastSealed` to a pool run (backuprun.js:270 passes `p.sealed` to weekly runs today); the pool run
  counting an unchanged ending as a clean pool run for accessFaultSince (parent P4); the weekly-by-choice mark from an
  unchanged ending in a choice period (parent section 1, P4); dropping `sealed` in the state write when a name was
  demoted, a rotation happened or the bucket changed (parent P4; c3a "Not in this slice"); the compaction of the
  table before the state write for this ending (c3a D8); the weekly runs' stat cache writes, the weekly unchanged
  ending's included (parent Review 30's second half, "an unchanged weekly run writes its stat entries after its final
  state write"); no failure mark and the run mark cleared on an unchanged pool ending (parent P4, Review 30; plan
  round 5 N5). And d reads a null `pool.bucketPrefix` on an unchanged answer as unknown, never as a bucket change:
  P4's bucket-change drop compares two non-null prefixes, as withRun's weekly rule does (backupstate.js:561), and a
  null never overwrites the state block's known `bucket` (section 5, plan round 5 W1).
- Skipping the extend pass or the walk on a run expected to be unchanged: the hash needs the walk's reading of every
  file; any earlier guess would be a prediction, and the parent's walk rule (section 3, "prediction never replaces reading") forbids answering on one.
- Any relay change, and any change to poolfake-10544.js.
- The no-entry name whose object is still present (a reset table under the same pool key): the walk ends `rotate`
  before the manifest phase (section 2). It is c2a's walk rule, merged and pinned by backuppoolwalk-10544.test.js
  :147-159; c3b neither reaches nor changes it.
- A shape check on lastSealed (section 3).
- The memory seams and M2 (c3a3, merged; c3b keeps them as they are, section 4).

## Weakest premise

That an unchanged answer may be given with no relay request at all: that when the hash equals the period's last
completed pool manifest and no name was demoted in this run, every object that manifest names is still on the relay
under the bucket that manifest's run used (the hash covers it: a different bucket is a rotation, which changes the
key id, poolseal-10544.md :179-180). The run checks its own names only against its TABLE (PROVED with a lock at or past the floor;
nothing is HEADed), and the table can be wrong in one way c3b cannot see: the relay losing an object the table still
holds as PROVED, or the pool bucket being changed on the relay, with no request in this run to report either. This is
the same trust the weekly unchanged answer places in its index (it too asks nothing), and the same trust a complete
pool run places in its PROVED names (they are named in its manifest unasked), so c3b adds no new exposure; but it is
the one premise here not measured by a check, because the fake relay cannot lose an object the table was never told
about without the test writing that loss in. If slice d's drill (parent e) shows the relay can drop a retained object
inside its lock, the unchanged answer must gain a cheap probe (one HEAD batch of the manifest's names) before it
answers, and this plan's "nothing spent" list gains that HEAD.

Second, smaller: that moving the hash to step 3b changes no complete run's hash (section 2; the period of section 2a
changes every pool hash's value on purpose, and this premise is about the move alone). It rests on poolContentHash
reading only the four fields and the key id, which c3a2's C2 sealedHash arm (poolmode2 :1063) re-checks on every run of that file.

Third (plan round 1 W1, "Where the plan and the code disagree" item 8): that a name the walk finds absent and PUTs
again makes the earlier manifest whole, so the run may still answer unchanged. It rests on the relay recording a
manifest's pool list by pool key and a pool grant moving that key's row to this week (relay db.rs:17268-17301 and
backuppool.rs:7-9 at 9bf1829922), read from code, not measured on a deployed relay; U7 checks the Mac's half against
the fake, which records no list for run 1 that could lose the key. If the relay ever keyed the list by row, or a
forgotten row took the earlier manifest's list entry with it, a re-PUT would have to force the seal (item 8's
rejected design, with storeBatch reporting its PUT-200s), and slice d's drill (parent e) is where that would show.

Fourth (plan round 2 W1, "Where the plan and the code disagree" item 9): that no pool manifest sealed under the old,
period-blind hash exists anywhere, so adding the period to poolContentHash strands no stored hash. Verified by grep
at HEAD, each with a control (section 2a, "The fixture grep"): no fixture or literal holds a pool hash, backuprun.js
builds no pool input, and C33's pool harness seeds no `sealed`. Not greppable: a state file on a developer's Mac from
a hand-run pool test; such a hash would only fail to match, costing one extra pool manifest, never a wrong answer.
