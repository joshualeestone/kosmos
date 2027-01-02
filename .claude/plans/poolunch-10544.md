# poolunch-10544: slice c3b of kosmos#10544, the pool run's UNCHANGED answer

**Branch note.** This file is named after the branch (`poolunch-10544`) because the PR gate looks for a plan of that
name. Unlike poolseal2-10544.md it is not a pointer: c3b's sketch in `.claude/plans/poolseal-10544.md` ("## c3b,
sketched", :1742-1754) said c3b would be planned in full after c3a merged, and this is that plan. Where this file and
the sketch differ, this file wins, and the c3b PR adds one line under the sketch's heading saying so (step 9).

Parent plan: `.claude/plans/poolup-10544.md` (VERSION 5.23): P4 (:18-34, an unchanged answer is a successful ending;
THE HASH SEPARATES THE TWO KINDS; a demoted name drops `sealed`), section 1 STAT CACHE (:138-190), section 2c (:268-276,
"the unchanged skip ... is decided after the walk, just before the seal, and is a successful ending"), section 5
(:398-412, "On an unchanged answer instead: the stat cache alone (the last completed manifest stays the earlier one)"),
Order of work c and d (:432-449), Checks "Review 30" and "Review 31" (:522-528). Sibling plan: poolseal-10544.md (c3a),
its sections 1, 2, 7 and 9 and its rule "Reaching the phase" (:881). c2c's order premise: poolmode-10544.md :46-50.

Every kosmos citation is at this branch's base, origin/main 9f529a5027 (c3a2 merged). c3a3 (the memory seams, in review
elsewhere) touches the same manifest block of backupsnapshot.js; see "Merge order". The relay is not read: c3b sends no
relay request and adds none.

## What finished looks like

With `input.pool` given (still only by tests; production passes none until slice d), a pool run given
`input.lastSealed` equal to the pool hash of the manifest it would seal, with no name demoted in the run, answers
`ok: true, unchanged: true` with that hash as `sealedHash`, shaped as the weekly unchanged answer plus a `pool` field
`{ end: 'unchanged', fallThrough: false, reason: null, ... }`, outside the allowlist as `complete` is. It seals nothing,
writes no manifest request reservation, asks no manifest grant, PUTs no manifest, records no pending manifest and sends
no /manifest-pool batch. On that answer it writes only the stat cache into the loaded table (section 7 of c3a, steps 3
and 4; in memory, as c3a does), never the last completed manifest's names. `backupstate.withRun` over the answer keeps
the period's `sealed` as it is. A pool run given any other lastSealed (a weekly hash, a stale hash, none) seals as c3a
does, and a weekly run given a pool hash seals as today. With this merged, slice d's switch-on no longer costs one
extra weekly manifest a period on a second pool run (poolseal-10544.md :27-29).

## 1. Where the check sits (the one order)

c3a's manifest phase (backupsnapshot.js:1606-1711) runs steps 1 to 12 (poolseal-10544.md section 1). c3b adds ONE step
between step 3 and step 4, numbered 3b so no c3a step comment or plan reference moves:

1. release `prows` and `vrows` (unchanged);
2. every chunk a file names is in `stored` (:1612, unchanged);
3. the distinct names fit MAX_POOL_PER_MANIFEST (:1616-1617, unchanged);
3b. **NEW.** The pool hash is computed here, once, and the unchanged check runs (section 2 below);
4. a bucket prefix is known (:1619);
5. the pending demotions re-gated, roomLeft first (:1621-1628);
6. the manifest built (:1630-1634); its hash line (:1635) is REMOVED, since step 3b computed `poolHash`;
7. to 12. as c3a.

Why there, and not where the sketch or the code's numbering would put it:
- After step 2: the unchanged answer says every name the earlier manifest named is still on the relay at a lock the
  manifest may name. Step 2 is what proves every chunk a file names is in `stored` this run (PROVED at the floor or
  stored by this run's walk, :1457-1466). An unchanged answer before it could vouch for a name the run never proved.
- After step 3: step 3 is a fact about the manifest (it could be a valid pool manifest at all). A tree over the cap
  can never have completed a manifest, so no lastSealed can match it; keeping 3 first means no answer of this run,
  ok or not, describes a manifest that could not exist.
- BEFORE step 4: an unchanged run usually sends no relay request at all (every predicted name PROVED at its lock, the
  pass asks nothing, the walk stores nothing), so no answer names a bucket and `state.pool.bucketPrefix` is only the
  given one (:1046). Step 4 exists because "the manifest goes to the pool chunks' bucket"; an unchanged answer sends no
  manifest. After step 4, a pool input with `bucket: null` would end `weekly` and its fall-through would seal a weekly
  manifest, spending where the right answer spends nothing.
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
const poolHash = poolContentHash(ctx, memberPk, poolKeyId, { files, redacted, skipped, skippedNotListed: skippedExtra });
const last = input.lastSealed;   // read once
if (typeof last === 'string' && last === poolHash && state.pool.demotedNames.size === 0) {
  ... the stat cache writes (section 4) ...
  return { ok: true, unchanged: true, sealedHash: poolHash, files: files.length, skipped: skipped.length + skippedExtra,
    skippedList: skipped.slice(-SKIPS_REPORTED).reverse(), uploaded, reused, added, bucket: state.bucket,
    pool: { end: 'unchanged', fallThrough: false, reason: null, poolCount: poolList.length, statsWritten } };
}
```

- The hash is the same value step 6 used to compute: poolContentHash (:975-978) reads only `m.files`, `m.redacted`,
  `m.skipped` and `m.skippedNotListed` plus the key id, and step 6's `pm` carries exactly these same four values (the
  same arrays, :1632-1633) with `namingKeyId: namingKeyIdOf(poolNamingKey)`. Nothing between 3b and 6 writes them
  (step 4 reads a prefix, step 5 hands the re-gate frozen views of rows, not of `files`). Step 6 keeps
  `namingKeyId: poolKeyId` in `pm` so the two cannot name different key ids, and the ok answer's `sealedHash:
  poolHash` (:1707) is unchanged in text. c3a2's C2 arm (poolmode2 :1063, sealedHash equals poolContentHash over the
  opened manifest) is the guard that the move changed no complete run's hash.
- `demotedNames` is the run's names demoted from PROVED: the pass's (:1259) and every storeBatch answer's `demoted`
  (:1439). The list's demotions come later and cannot happen on this path. A file demoted by the names test (c2c D4,
  `pendingDem`, kind 'names') is NOT a demoted name: its prediction was wrong, no relay object was found missing, and
  this answer's stat writes correct its entry. See "Where the plan and the code disagree", item 4.
- `input.handover` stays refused at input (section 3), so `ho` is always undefined in pool mode and the weekly
  condition's `!ho` has no pool counterpart.
- `last` is read once so the comparison and its type test see one value; no check pins this (take's Object.assign in
  both test files copies a getter's value, so a test cannot hand in a getter), and none is written for it.

## 3. The input check

- poolInputProblem (:211-232) stops refusing a string `lastSealed`. The line at :216-217 becomes
  `if (input.handover !== undefined) return 'pool mode takes no hand-over';` with its comment rewritten to "A hand-over
  is never pooled (kosmos#10544 c3b accepts lastSealed: plan poolunch-10544)". The hand-over refusal is the sketch's
  "the hand-over refusal stays".
- No shape check is added for lastSealed: the weekly path takes any string and compares it (:1726), and a value that is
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

To keep one copy of the rule, c3b lifts c3a's lines :1694-1704 into a function in backupsnapshot.js,
`poolStatWrites(table, state, listed)` (throws on failure, returns nothing). The complete path becomes
`try { table.setManifestNames(poolList); poolStatWrites(table, state, listed); } catch { statsWritten = false; }`,
the same calls in the same order; the unchanged path is `try { poolStatWrites(...) } catch { statsWritten = false; }`.
c3a2's C12 (poolmode2 :1392-1462) pins the complete path's writes, their order and the drop rule, so the lift is covered
where it lands. Not exported (no test needs it by name; the reachability test looks only at exported names).

As c3a: the table file is not written (compaction is d's), and no state file is written by takeSnapshot. Slice d
orders compaction before the state write for this ending too (c3a D8).

## 5. The answer, and how it differs from the weekly unchanged answer

takeSnapshot (:920-962) then adds `manifestAsks: 0` (no ask was counted), no `askedAt`, and `statEntries` (or
`statEntriesDropped: true`); poolAnswer (:239-252) merges the pool state. The final answer:

```
{ ok: true, unchanged: true, sealedHash, files, skipped, skippedList, uploaded, reused, added, bucket,
  manifestAsks: 0, statEntries | statEntriesDropped,
  pool: { end: 'unchanged', fallThrough: false, reason: null, poolCount, statsWritten,
          because: undefined, bucketPrefix, charge, demoted: 0 } }
```

poolAnswer change: `moveAll` (:245) gains `&& pool.end !== 'unchanged'`, so the answer keeps its keys at the top and no
`because` is set (D9's reason: backuprun reads `ok === true` at :290, withRun reads `unchanged` and `sealedHash` at
backupstate.js:570, personalbackup reads skipped and skippedList, and under `pool.*` none of them would see them).

The weekly unchanged answer (:1726-1728, then the same takeSnapshot additions) differs in exactly these:
| field | weekly unchanged | pool unchanged |
|---|---|---|
| `sealedHash` | contentHash, weekly naming key id, weekly names | poolContentHash, tagged 'pool', pool key id, pool names |
| `pool` | absent | present, end `unchanged` |
| `uploaded`, `reused` | the walk's counts | always 0 (the pool walk counts neither, c3a D9) |
| `added` | chunks this run stored under the index bucket | always an empty Map (pool mode adds nothing to it) |
| `statEntries` | only with a poolNamingKey | always (pool mode needs the key) |
| the stat cache | not written (slice d writes weekly entries) | written into `pin.table` |
Same keys otherwise, in the same meaning: `ok`, `unchanged`, `files`, `skipped`, `skippedList`, `bucket` (the index's,
`state.bucket`), `manifestAsks` 0, no `manifestKey`, no `askedAt`, no `sealedInProcess`, no `poolNames`.

withRun over it (backupstate.js:556-571): `manifestAsks` 0 sends nothing to the count and drops nothing; `ok &&
!unchanged` is false, so `sealed` is not replaced; `bucket` is the index's, so it does not drop `sealed`; `added` is
empty, so the index is unchanged. backuprun (:290) counts it as a run that took a snapshot, as it counts the weekly
unchanged answer; stripState (:175-180) drops `statEntries` as for every answer. No production caller passes `pool`
until d, so no production answer carries this shape in c3b.

## 6. What is spent, and what is not

Spent, as on every pool run and unchanged by c3b: the prediction, the gate and its hooks, the extend pass for PROVED
names whose lock is short, the pass re-gate, and the walk (every listed file read, every name HEADed or stored as the
walk decides), with their charges. The hash can only be known after the walk reads every file, so none of that can be
skipped by this check; see "Not in this slice" for the pass.

Not spent on an unchanged answer (each one asserted by a check in section 8):
- no seal (sealOffThread is not called; the seal worker marker stays absent);
- no `deps.beforeManifest` call, so no manifest request reservation written to disk (backuprun.js:250-257);
- no manifest grant request (MANIFEST_ROUTE; `manifestAsks` 0; `run.charge.bytes` does not move);
- no manifest PUT (the bucket's non-pool PUT count does not move);
- no `table.setPending`, no /manifest-pool batch (MANIFEST_POOL_ROUTE), no forced stale pass (/extend after the walk);
- no walk-phase re-gate call at step 5 and no step 5 roomLeft end;
- no `setManifestNames`.

Checked against the parent: section 5 "On an unchanged answer instead: the stat cache alone (the last completed
manifest stays the earlier one)"; P4 "(ok with unchanged ..., so no manifest is needed) is a SUCCESSFUL ending ...:
no fall-through"; section 2c "decided after the walk, just before the seal"; #12032's unchanged answer "seals nothing
and asks for no grant" (:964-966). The sketch adds nothing the parent does not (it says "nothing spent on the manifest
yet", which this list makes exact). Nothing here needs the relay's answer, so no relay behaviour is assumed.

## 7. Doc and comment updates in the code (every c3b mention made true)

In engine/backupsnapshot.js:
- :216-217, the refusal and its comment "The unchanged answer is c3b's (plan poolseal-10544)" (section 3).
- :814-817, the lastSealed paragraph of takeSnapshot's doc: add "In pool mode the hash is the pool hash
  (poolContentHash) and the answer also carries `pool` { end: 'unchanged', ... } (kosmos#10544 c3b); a run with a
  demoted name always seals."
- :872, the refusal list "a lastSealed or a hand-over given" becomes "a hand-over given".
- :876-880, "with two exceptions: ... precheck ... and the complete answer" becomes three exceptions, adding "and the
  unchanged answer (the manifest phase, below), which keeps the weekly unchanged answer's keys at the top, with end
  unchanged".
- :906-917, the manifest phase paragraph: after "the distinct names fit MAX_POOL_PER_MANIFEST ... (else weekly)" add
  "then, when input.lastSealed equals the pool hash and no name was demoted, the unchanged answer: the stat cache
  written, nothing sealed or asked, pool { end: 'unchanged', fallThrough: false, reason: null, poolCount,
  statsWritten } (c3b)", and the successful ends listed become `complete` and `unchanged`.
- :243-245, poolAnswer's comment "A complete pool run is a stored snapshot (c3a2, D9)" gains "and an unchanged one
  answers as the weekly unchanged one (c3b)".
- :1635 removed and a 3b comment added at the new step, naming this plan.
In engine/backupsnapshot-poolmode-10544.test.js:
- :222-224, C1's comment and arm naming c3a C14's lastSealed arm are removed with the arm (section 8, C1m).
- :1222-1223, "c3b's unchanged check reads this hash" becomes "the unchanged check (c3b, step 3b) reads this hash".
Not a slice mention, so left alone: poolmode2 :465-468, where `c3b` is a local variable name for a second relay.
engine/backuprun.js:178 ("for c3 to write") stays true: c3 now writes them on both successful pool endings.

## 8. Checks to write

### Reaching the check (this slice's form of c3a's "Reaching the phase", poolseal-10544.md :881)
- An arm whose subject is the UNCHANGED answer needs no separate "reached" premise for the check itself, since no other
  site answers `pool.end === 'unchanged'`; it asserts that end first, with `r.pool.because` and the top-level
  `r.because` in the message. It then asserts, before its subject, that the walk ran over the whole tree:
  `r.files === <the tree's file count>` and `r.statEntries.length === <that count>` (a run that stopped early has
  neither), and that its lastSealed came from a priming run that completed: `r1.pool.end === 'complete'` and
  `/^[0-9a-f]{64}$/` on `r1.sealedHash`.
- An arm whose subject is "this run SEALED despite a lastSealed" asserts `reached(r)` (manifestAsks >= 1) and
  `r.pool.end === 'complete'` first, since an early end (budget, regate, weekly) also answers "not unchanged". Where
  the point is that the hash MATCHED and something else made it seal (a demotion), it also asserts
  `r.sealedHash === lastSealed`; where the point is that the hash did NOT match, it asserts
  `r.sealedHash !== lastSealed`.
- An arm whose subject is an end BEFORE 3b (none is new here) keeps c3a's rule: exact end and exact sentence.
- Every run given `pool` passes the whole pool form (c3a's rule, poolmode2's `poolForm`, :131); every worst case is set
  through the file's `budget` helper.

### The checks
Unit file (engine/backupsnapshot-poolmode-10544.test.js), through its `take` with fakeStore, fakePass, fakeManifest,
fakeList and sealMarker (:1310); end-to-end file (engine/backupsnapshot-poolmode2-10544.test.js), through the real pass,
storeBatch, uploadManifest and sendPoolList against test-support/poolfake-10544.js, which needs NO change (an
unchanged run uses only routes it already answers, and the check is that the manifest routes are never called).

- **C1m (unit, migration of C1 :181-237).** The case `['a lastSealed', ...]` (:193) and its sentence assert (:223-224)
  are removed; the refusal sentence the hand-over arm now ends with is `'pool mode takes no hand-over'`, asserted on
  that arm (Reaching: a refusal is asserted by its sentence). New arms after the control: `lastSealed: 'a'.repeat(64)`
  and `lastSealed: 5` each reach the gate (`gated === 1`) and end `complete` (reached). Mutants: the old refusal kept
  (the new arms end `input`: red); the refusal dropped for a hand-over too (its arm no longer ends `input`: red).
- **U1 (unit): two pool runs over one tree, the second unchanged, nothing asked.** Tree of three text files. Run 1 on
  a fresh table completes (premise). Run 2 on a second fresh table primed with run 1's stat entries except one file's
  (so the write is observable), given `lastSealed: r1.sealedHash`, with fakeManifest, fakeList, sealMarker, a
  counting beforeManifest and a poolRegate that records phases. Assert: end `unchanged`, `ok` true, `unchanged` true,
  `sealedHash === r1.sealedHash`; `manifestAsks` 0 and no `askedAt` key; fakeManifest, fakeList and beforeManifest
  called 0 times; the seal marker absent; no poolRegate call with phase 'walk'; `pool` is exactly `{ end:
  'unchanged', fallThrough: false, reason: null, poolCount: <distinct names>, statsWritten: true, because: undefined,
  bucketPrefix: PFX, charge: { objects: 0, bytes: 0 }, demoted: 0 }` (premise for the charge: the gate view's
  `extendNames` is empty, since the primed table proves no name, and fakeStore charges nothing);
  top-level keys exactly `ok, unchanged, sealedHash, files, skipped, skippedList, uploaded, reused, added, bucket,
  manifestAsks, statEntries, pool`; `Object.hasOwn(r, 'because')` false; `uploaded` and `reused` 0 and `added.size` 0;
  the table: the left-out file's entry now equals its entry in `r.statEntries`, every other entry equal,
  `t2.pending` null, `t2.manifestNames.size` 0. CONTROL in the same test: the same run 2 with
  `lastSealed: 'f'.repeat(64)` reaches the phase and ends `complete` with the seal marker written, so the arm can
  give the sealing answer.
  Mutants, each red: compare against `contentHash(ctx, memberPk, namingKeyId, ...)` (the weekly hash, the sketch's
  named control); the check after step 7 (marker written); after step 9 (beforeManifest called); after step 10
  (fakeManifest called, manifestAsks 1); `moveAll` without the `unchanged` exemption (top-level `because` is the
  fixed sentence, `unchanged` under `pool`); `setManifestNames(poolList)` on this path (`manifestNames.size` > 0);
  `poolStatWrites` not called here (the left-out entry missing); the condition reduced to a string test (the CONTROL
  answers unchanged); `statsWritten` hard-coded or missing (`pool` deepEqual).
- **U2 (unit): the stat cache on unchanged, the two rules and the catch.** Over U1's primed tree, each arm given the
  matching lastSealed and first asserting end `unchanged` and the whole-tree premise: (a) `entryHook` throwing on the
  second file (c3a C12's mechanism, poolmode2 :1418-1424) gives `statEntriesDropped: true` (premise), and a spied
  setStat is called 0 times; (b) with entries dropped as in (a), a table entry for a listed file whose size differs by
  one is dropped, and one equal to the listing is kept (the drop rule, one field; c3a C12 pins all four fields on the
  shared function); (c) a table whose setStat throws answers `ok` true, `unchanged` true, `statsWritten: false`.
  Mutants: the dropped flag ignored ((a) red); dropStat skipped ((b) red); dropStat applied to every file without an
  entry ((b)'s kept entry gone: red); no catch ((c) ends `failed`: red).
- **U3 (unit): a demoted name seals.** Run 2 as U1's with the matching lastSealed, and (a) fakeStore answering
  `demoted: [<one name of the tree>]` on its batch, (b) fakePass answering `demoted: [<one name>]` over a table that
  predicts and PROVES that name short (so the pass asks it). Each: reached, end `complete`, `sealedHash ===
  r1.sealedHash` (the hash matched; only the demotion decided), `pool.demoted` 1. Mutant: the
  `demotedNames.size === 0` term removed (both answer unchanged: red). The CONTROL is U1 (no demotion, unchanged).
- **U4 (unit): the hash separates the two kinds (c2c's order premise, poolmode-10544.md :46-50, discharged).**
  (a) A weekly run over the tree (C25's weekly stubs, :697-708) completes with a hex sealedHash (premise); a pool run
  given it as lastSealed reaches the phase and ends `complete` with a sealedHash different from it. (b) A weekly run
  given the pool run's sealedHash calls its uploadManifest stub once and answers `ok` true without `unchanged`.
  CONTROL for (b): the weekly run given its own sealedHash answers `unchanged: true` with the stub not called, so the
  weekly check is live in that arm. (c) The shape: U1's answer's top-level keys equal the weekly CONTROL's plus
  `pool`, exactly. Mutants: the pool check accepting any string ((a) red); a pool answer key added or dropped ((c)
  red). Not a mutant here: the pool block falling through to the weekly check at :1726; the block has no path out
  (every branch returns), and a weekly contentHash over pool names matches no weekly run's hash, so no arm could see
  it; left to review, as c2c's premise said ("or give the pool run its own hash").
- **U5 (unit): the check sits before steps 4 and 5.** Each arm first builds the matching lastSealed from a complete
  run over the same tree (premise). (a) c3a C10's setup (:1277-1307: one file's entry with another name, so a names
  demotion is pending at step 5) given the lastSealed and the poolRegate that says no at step 5: end `unchanged`, no
  'walk' poolRegate call, `manifestAsks` 0; C10's own arms unchanged, as its CONTROL. (b) c3a C11's roomLeft arm
  (:1343-1350: a storeBatch figure too small, which ends `budget` with POOL_ROOM_WHY at step 5) given the lastSealed:
  end `unchanged`; the same arm without it still ends `budget` with POOL_ROOM_WHY (CONTROL, asserted in the same
  test). (c) a pool input with `bucket: null` whose fakeStore names no bucket, given the lastSealed: end `unchanged`
  with `pool.bucketPrefix` null; the same arm without lastSealed ends `weekly` with NO_BUCKET_WHY (CONTROL, c3a C16's
  arm). Mutants: the check after step 5 ((a) and (b) red); after step 4 ((c) red); step 3b's hash computed over `pm`
  after step 6 instead (needs the check after 6: all three red).
- **U6 (end to end, poolmode2): two pool runs over one tree against the fake relay.** C20's run 1 (:136-158) completes
  (premise, storedOf). Run 2: `primedFrom(r1, t1)` at the real locks, `relayK(b, r1)`, `poolForm(b, t2)`,
  `lastSealed: r1.sealedHash`. Assert end `unchanged`, the whole-tree premise, `routes(c2)` holds no MANIFEST_ROUTE,
  MANIFEST_POOL_ROUTE, GRANT_ROUTE, POOL_HEAD_ROUTE or EXTEND_ROUTE (every name PROVED at its lock: nothing sent at
  all), `puts(b)` and `manifestPuts(b)` unchanged, and the table's entries equal `r2.statEntries`. Then withRun over
  it (as poolmode2 :1131-1137): `sealed` stays `r1.sealedHash`, `bucket` and the index unchanged. Second arm: one name
  PROVED at `FLOOR() - 1`: exactly one /extend (the pass), still `unchanged`, still no manifest route. CONTROL:
  run 2 with `lastSealed: 'f'.repeat(64)` reaches the phase, ends `complete` and adds exactly one manifest PUT.
  Mutants: the same as U1's placement mutants through the real uploadManifest (a check after step 10 adds a manifest
  PUT and a MANIFEST_ROUTE: red); withRun is not changed by c3b, so no withRun mutant is claimed.
- **Migration, the complete path after the lift.** c3a2's C12 (poolmode2 :1392-1462) and C2 (:1005, its sealedHash
  assert :1063) run unchanged and must stay green: they are the check that `poolStatWrites` and the moved hash changed
  nothing for a complete run. No assertion in either changes.

Run before each review round: both pool test files, backupsnapshot.test.js (the weekly unchanged check is not touched,
and this is its guard), backuprun.test.js (which passes lastSealed on weekly runs), then `yarn test:pre-pr`.

## 9. The plans (every c3a line naming c3b, made true or updated)

In the c3b PR, in `.claude/plans/poolseal-10544.md` (each an added clause, nothing of c3a's record rewritten):
- :19-21 (the split's c3b bullet): add "planned in full in poolunch-10544.md".
- :27-29 ("d after c3b", "refused at input (`lastSealed` is a string, backupsnapshot.js:206)"): add "(c3b removes that
  refusal, poolunch-10544.md section 3)". The line number in it was already :217, not :206, at c3a2's merge; the added
  clause says so rather than editing the recorded text.
- :31-33 (D10, the split's weakest premise): add the finding that it held in its letter (c3b reads no field c3a's
  answer lacks: the hash inputs and `demotedNames`) but not in spirit: c3b MOVES c3a's hash computation earlier
  (step 3b), a change inside c3a's block, reviewed in c3b.
- :182 ("In c3a nothing compares against it yet (lastSealed refused); c3b does."): add "(step 3b, poolunch-10544.md)".
- :842-843 ("Not in this slice: c3b ..."): left as c3a's record.
- :862 ("c3b only on a pool unchanged"): made true by section 4 here; no edit.
- :1742 (the sketch heading): add one line under it: "Planned in full in poolunch-10544.md; where the two differ, that
  plan wins (its 'Where the plan and the code disagree')."
In `.claude/plans/poolup-10544.md`: :441-444 (Order of work d) stay true ("d comes after c3b"; "c3b only on a pool
unchanged"); no edit.
In `.claude/plans/poolmode-10544.md`: :46-50's order premise is discharged by U4 and the block's structure; no edit
(it is c2c's record; this file says so).

## Steps in order (files and functions)

1. engine/backupsnapshot.js `poolInputProblem`: the lastSealed refusal off, the hand-over sentence (section 3).
2. engine/backupsnapshot.js, a new module-level `poolStatWrites(table, state, listed)` with c3a's :1694-1704 body;
   `snapshotInner`'s step 12 calls it (section 4).
3. engine/backupsnapshot.js `snapshotInner`: step 3b (section 2); step 6 takes `namingKeyId: poolKeyId` and its hash
   line goes.
4. engine/backupsnapshot.js `poolAnswer`: `moveAll` exempts `unchanged` (section 5).
5. engine/backupsnapshot.js doc and comments (section 7).
6. engine/backupsnapshot-poolmode-10544.test.js: C1m, U1 to U5, the :1222 comment.
7. engine/backupsnapshot-poolmode2-10544.test.js: U6.
8. Each mutant of section 8 applied by hand, seen red, reverted; recorded in the PR body with the arm that went red.
9. The plan edits of section 9; `yarn test:pre-pr`; the review loop until a round has no BLOCKER, WARNING or
   CONVENTION; merge through the pool.

## Merge order

c3a3 adds `deps.memoryAt` sites in the same manifest block (after-stringify and after-post inside the pool phase,
poolseal-10544.md section 8), so c3b and c3a3 touch adjacent lines. Whichever merges second rebases and re-runs both pool
files; c3b's step 3b is between steps 3 and 4 and adds no seam, so no memoryAt point moves relative to the stringify,
post or seal it measures. c3a3's M2 figures are taken on runs given no lastSealed, so c3b does not change them.

## Where the plan and the code disagree, and the call

1. **Where the check sits.** The sketch: "After section 2's manifest and hash and BEFORE section 3". The parent:
   "after the walk, just before the seal". c3a's code: step 4 (no bucket, section 4) and step 5 (section 3's re-gate
   and roomLeft) come BEFORE step 6 (section 2's manifest and hash), so the sketch's "after 2, before 3" names no point
   in the code's order. The call: step 3b, the hash alone, after steps 2 and 3 and before 4 (section 1). Rejected:
   building the whole manifest first, and the check after step 5 or at the seal (section 1's reasons).
2. **The allowlist.** The sketch says the answer is "outside the allowlist as `complete` is (D9)"; poolAnswer exempts
   only `precheck` and `complete` by name (:245), so the sketch's shape would have had its keys moved under `pool` and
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
   new manifest and spend a grant for nothing.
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

## Not in this slice

- Slice d: passing `lastSealed` to a pool run (backuprun.js:270 passes `p.sealed` to weekly runs today); the pool run
  counting an unchanged ending as a clean pool run for accessFaultSince (parent P4); the weekly-by-choice mark from an
  unchanged ending in a choice period (parent section 1, P4); dropping `sealed` in the state write when a name was
  demoted, a rotation happened or the bucket changed (parent P4; c3a "Not in this slice"); the compaction of the
  table before the state write for this ending (c3a D8); the weekly runs' stat cache writes, the weekly unchanged
  ending's included (parent Review 30's second half, "an unchanged weekly run writes its stat entries after its final
  state write").
- Skipping the extend pass or the walk on a run expected to be unchanged: the hash needs the walk's reading of every
  file; any earlier guess would be a prediction, and the parent's walk rule (section 3, "prediction never replaces reading") forbids answering on one.
- Any relay change, and any change to poolfake-10544.js.
- A shape check on lastSealed (section 3).
- The memory seams and M2 (c3a3).

## Weakest premise

That an unchanged answer may be given with no relay request at all: that when the hash equals the period's last
completed pool manifest and no name was demoted in this run, every object that manifest names is still on the relay
under this run's bucket. The run checks its own names only against its TABLE (PROVED with a lock at or past the floor;
nothing is HEADed), and the table can be wrong in one way c3b cannot see: the relay losing an object the table still
holds as PROVED, or the pool bucket being changed on the relay, with no request in this run to report either. This is
the same trust the weekly unchanged answer places in its index (it too asks nothing), and the same trust a complete
pool run places in its PROVED names (they are named in its manifest unasked), so c3b adds no new exposure; but it is
the one premise here not measured by a check, because the fake relay cannot lose an object the table was never told
about without the test writing that loss in. If slice d's drill (parent e) shows the relay can drop a retained object
inside its lock, the unchanged answer must gain a cheap probe (one HEAD batch of the manifest's names) before it
answers, and this plan's "nothing spent" list gains that HEAD.

Second, smaller: that moving the hash to step 3b changes no complete run's hash (section 2). It rests on poolContentHash
reading only the four fields and the key id, which c3a2's C2 sealedHash arm (poolmode2 :1063) re-checks on every run of that file.
