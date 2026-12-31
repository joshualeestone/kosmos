# kosmos#10544 poolup slice c2a: storing one batch of pool chunks (the walk's per-name rules)

Parent plan: `.claude/plans/poolup-10544.md` section 3, "WALK". Stacked on c1 (`poolextpass-10544`, PR #12063). Slice c2
is split: c2a (this) is a standalone module, `engine/backuppoolwalk.js`, that nothing calls yet; c2b wires it into
`backupsnapshot.js`'s walk. The coordinator's `KOSMOS_BACKUP_POOL` switch is off.

## In this slice
`storeBatch(deps, table, items, ctx, run)` (the module header in engine/backuppoolwalk.js is the contract; this list is
its summary): items are the walk's chunk names in listing order, each `{ name, seal }` (seal() gives the sealed bytes,
called only for a name that is PUT). For each name, by its table entry:
- PROVED with a lock at or after the manifest lock: listed. Nothing spent.
- PROVED with a shorter lock: every such name in ONE extend pass (c1), no bytes held; a name it demotes goes round once
  more and is sealed then.
- A CANDIDATE with seals: HEAD first (askPoolHead, batches of at most 500; a link past its deadline is fetched again).
  A 200 matching any seal, set-aside ones included, proves it (then extended if short). `unknown` drops the seals and
  goes on as a new name. Any other answer S3 gave is POSSIBLY ABSENT: a new seal and PUT.
- Otherwise: seal, `addSeal` (flushed before the PUT), pool grant, PUT (If-None-Match).
  - 200: PROVED.
  - retry and expiry: the same URL while the grant lasts, then a new grant for the same name, as the uploader does.
  - 412: HEAD. A match proves it. A 200 matching nothing ends the run ROTATE. A 403 is an ACCESS fault. Anything else
    ends the run with the seals kept.
  - any other refusal: an ACCESS fault.
- Every grant and extend is charged against `run.charge`. The batch stops before one that would pass `run.worstCase`
  (`ended: 'budget'`), and a grant's `remaining` below `run.weeklyCost` ends it the same way.

It returns `{ ok: true, proved }` or `{ ok: false, end, because, code?, proved }`, proved a Map name -> { key,
lockedUntilMs }; the charge is kept in `run.charge` ({ objects, bytes }), changed in place. `end` is one of `weekly`,
`access`, `breaker`, `rotate`, `budget`, `poolOff`, `moved`, `member` (no `quota`: a 429 ends weekly). The caller (c2b) maps each to section 3's period rules.

## Table change (backuppooltable.js)
A new record `{ t: 'a', n, md5, size }`, SET ASIDE. At four seals, and only after a POSSIBLY ABSENT answer, the oldest
seal is moved to the name's set-aside list. It no longer counts toward MAX_SEALS, but a HEAD 200 is still compared
against it. A proof clears the set-aside seals: the replacing PUT's 200, or a HEAD that settled the name, is a proof, so no
separate release record is needed. Compaction keeps them. A load accepts the record.

## Not in this slice
- Wiring into the walk, the re-gate after the extend pass, accessFaultSince and the 7-day pool-off: c2b and d.
- The manifest phase (stale re-extends, /manifest-pool): c3.

## Decided
- **A standalone module, as c1 was.** It can then be tested name by name with a fake relay and a fake S3, without the
  walk's file reading.
- **Set aside is a table record, not memory.** A run killed between the set-aside and the replacing PUT must still
  compare a later HEAD against the old seal, or a 200 for the old bytes would read as ROTATE.
- **The budget check comes before each grant and extend, not after.** A demotion in the walk can then never spend the
  fallback's room.

## Weakest premise
- That a 403 on a HEAD from a URL inside its life means "possibly absent" and not an access fault. It rests on the
  bucket policy (`deploy/backup-account-setup.sh` policy_doc) giving a key that cannot list a 403 for a missing object.
  The drill (slice e) confirms it. If it is wrong, a key with no read access would PUT every name and get a 412 each
  time, which the 412-then-403 rule ends as access.

## Review log
- Round 1 (sonnet, 01d6197020): 1 BLOCKER, 8 WARNING, 0 CONVENTION, 3 NIT. To fix in round 2:
  - B1: all of toPut is sealed and held up front (unbounded memory), and seals are journaled before any charge.
    Restructure into groups of 16 (or a byte cap): charge, seal, journal, grant, PUT, then drop the buffers.
  - W1: a 500-name grant is PUT in sequence past its 15 minutes. Use smaller grants (the groups above), or regrant the
    rest together before expiry.
  - W2: after a regrant, the retry rules still read g.expiresAtMs. Keep each link's own expiresAtMs.
  - W3: the HEADs after a 412 never refresh their links. Share one HEAD helper with step 2.
  - W4: a HEAD link's life is read from expires_at against the Mac clock. Use askedAt + lifetimeMs - margin; parsePoolHead
    needs to return lifetimeMs. Recheck a refetched link.
  - W5: only objects are budgeted. Carry { objects, bytes } for weeklyCost and worstCase, and check remaining on g2 and
    on extend answers too.
  - W6: the ETag circuit breaker returns plain access. Return code 'etag_mismatch' (the spec turns the pool off for 7
    days), and test it.
  - W7: a HEAD proof is journaled at lock 1, but the spec section 1 lower bound is retain_until_for(end of the seal's
    period). Compute that from v.seal.period.
  - W8: untested: the regrant and its charge, the HEAD refetch, unknown after a 412, a lost grant's refund. Inject
    deps.now and assert run.charge.
  - NITs: a name demoted in step 4 ends as "not settled" (loop it back to the PUT); the extend residual now applies per
    group of 16; the test title claims "journaled before its PUT" but nothing asserts it.
- Round 1 fixes (after b127436b1b):
  - B1, W1: toPut goes in groups of IN_WALK_PUT (16): seal in memory, charge objects and bytes, journal the seals, one
    grant, the PUTs, the group's 412 HEADs, then the buffers dropped. A group the budget refuses journals nothing.
  - W2: each link keeps its own deadline; a regrant's link has its own grant's.
  - W3, W4: one HEAD helper (headNames) for step 2 and after a 412. Every deadline is askedAt + lifetimeMs - 60 s on this
    Mac's clock; parsePoolHead returns lifetimeMs (the shortest head link's signed life). Only the names not yet HEADed
    are asked again; a fresh answer already past its deadline ends weekly.
  - W5: run is { charge, worstCase, weeklyCost } each { objects, bytes } (worstCase counts may be null). remaining is
    checked on every grant, regrant and extend answer. DECIDED: a low remaining ends the batch AFTER that grant's links
    are used, not before: they are already counted, and dropping them wastes the allowance the check protects.
  - W6: end 'breaker', code 'etag_mismatch'; the name stays a CANDIDATE.
  - W7: a HEAD proof is journaled at headLockOf(seal) = periodEndMs(seal.period) + 30 d + 15 min, HEAD_LOCK when the
    period does not read. (Corrected in round 2: a set-aside seal keeps its real period across a reload, since applyAside
    moves the existing seal; the 2000-W01 default only fills a record with no period.)
  - W8 and NITs: tests for the regrant and its charge, a dead link never sent, the HEAD refetch, unknown after a 412, a
    lost grant's refund, journaled before the grant, the group order; a name an extend demotes goes round once more.
  - Weakest premise: that a seal's period is never later than the period of the grant its bytes were PUT under. A seal
    is journaled just before its grant in the same run, so a run crossing Monday gets a LATER lock, never an earlier one.
- Round 2 (opus, 5d81cc490e): 0 BLOCKER, 5 WARNING, 0 CONVENTION, 7 NIT. Fixed:
  - W1: no regrant once a remaining is low (a regrant is a new counted request).
  - W2: the in-walk extend is ONE extendPass over all short names, so c1's pass-wide 403 rules hold. DECIDED: the plan's
    "16 names with sealed bytes held" was for re-uploading from held bytes; this design holds none for an extend (a
    demoted name goes round again and is sealed in a PUT group of 16), so the extend needs no group.
  - W3: the pool-head route not offered (404 with no code, the tunnel not signing it) or 409 read_needs_escrowd ends
    poolOff, never access.
  - W4: any S3 answer to a candidate's HEAD that is not a 200 is POSSIBLY ABSENT (plan section 3); no answer at all
    (network, or this Mac refusing) ends weekly.
  - W5: tests for a set-aside seal matched by a HEAD, a low remaining on a regrant and on an extend, the single extend
    pass, the set-aside journal refund. 28 tests; round 2 mutants 8 of 8 red.
  - NITs fixed: a proof the table refuses is never reported; a PUT proof short of floorMs is extended, not listed; the
    plan's end list and item shape; the 2000-W01 note.
  - DECIDED (N4): a group's 16 seals are journaled together before its one grant, not one per PUT. A kill after the
    journal leaves at most 16 seals never PUT; each is a CANDIDATE whose next HEAD answers 404 and is PUT then. Bounded,
    and it lets one grant serve the group.
  - DECIDED (N5): storeBatch puts no cap on items; c2b's batch size bounds the plaintext the seal closures keep alive.
- Round 3 (sonnet, ef3ec80ffa): 0 BLOCKER, 1 WARNING, 0 CONVENTION, 4 NIT. Fixed:
  - W1: a pool-head answer that fails its checks is access (askPoolHead now marks it badAnswer instead of dropping the
    mark), as c1 reads a bad /extend answer; another epoch or bucket stays moved.
  - N1: seal() may be called a second time for one name (412, HEAD proof, extend demotes, round 2); the contract says so.
  - N2: what an extend pass extended before it ended is listed in proved.
  - N3: a test for the extend refund (refused before sending gives the charge back).
  - N4 NOT CHANGED: the table's PERIOD_RE refuses the coordinator's p<seconds> fallback label (a time outside years
    -9999 to 9999), so periodEndMs's p branch is unreachable through a stored seal. It predates this slice, and
    takeSnapshot refuses such a clock before any of this runs.
  - 30 tests; round 3 mutants 3 of 3 red.
- Round 4 (opus, 59c5e3e626): 2 BLOCKER, 0 WARNING, 0 CONVENTION, 2 NIT. Fixed:
  - B1: engine.reachable.test.js EXCUSED storeBatch (not wired until c2b), like extendPass and askPoolHead. I never ran
    the repo's own gates during rounds 1 to 3; pre-pr runs before the next round (my memory rule, broken again).
  - B2: the tests' periods follow the clock (THIS_WEEK, OLD_WEEK ten weeks back), with their premises asserted, so
    nothing turns red on 2027-01-07.
  - N3: a name still proved that reaches a PUT is demoted first (a proved entry cannot set a seal aside).
  - N4: the plan's return shape matches the code.
- Round 5 (sonnet, b86592a771): 1 BLOCKER, 1 WARNING, 0 CONVENTION, 4 NIT. Fixed:
  - B1: the set-aside tests' other seals take MID_WEEK (five weeks back) from the clock, between OLD_WEEK and now.
  - W1: storeBatch returns bucketPrefix on every answer, so c2b can record a new block's bucket; tests for the bucket
    fixed by the first answer and a later grant under another bucket (moved).
  - N: the entry read before a demote is guarded and refunds; the plan's slice summary matches the code.
  - NOT CHANGED: the demote before a re-PUT stays as defensive code with no test (no path reaches it after a pass that
    succeeds); one extend pass per batch is the Decided line of round 2.
- Round 6 (opus, c9b4550a4c): 0 BLOCKER, 2 WARNING, 0 CONVENTION, 3 NIT. Fixed:
  - W1: a test that parsePoolHead's lifetimeMs is the SHORTEST link's life (one link signed for 120 s beside 300 s).
  - W2: tests that a pool-head answer and an extend answer each fix the run's bucket (a later grant under another is moved).
  - N1: a regrant refused for budget or a low remaining leaves that name a CANDIDATE; the group's other counted links are
    used before the batch ends.
  - N2: a grant (or regrant) for another period than ctx.period ends 'newPeriod' before any PUT, as today's walk does.
  - N3: oldestSealNames ranks by the oldest seal, set-aside ones included.
  - 37 tests; round 6 mutants 6 of 6 red.
- Round 7 (sonnet, ec1faf68a2): 0 BLOCKER, 1 WARNING, 0 CONVENTION, 4 NIT. Fixed:
  - W1: a test for a regrant the budget refuses (no regrant, the other link used, ends budget).
  - N1 to N3: tests for a regrant in another period, a PUT 200 with no ETag (breaker), a PUT proof short of floorMs.
  - N4: a name demoted a second time in one run is an access fault, as P3 says of any further trip past its two
    named exceptions (it was weekly, "not settled").
  - 41 tests; round 7 mutants 6 of 6 red.
- Round 8 (opus, 31114dad2f): 0 BLOCKER, 1 WARNING, 0 CONVENTION, 2 NIT. Fixed:
  - W1: one record of the names any extend left unproved in this run (step 1's included); a second is access at once,
    so no third extend is asked for and a tight worst case cannot turn the fault into budget. Tested from a PROVED
    short name with the worst case at exactly two trips.
  - N1: the stale "left to the next run" comment, and the header's access entry names the rule.
  - N2: once one regrant in a group is refused, no other name in it asks for one (tested where the second would fit).
  - 43 tests; round 8 mutants 2 of 2 red.
- Round 9 (sonnet, 94232222c5): 0 BLOCKER, 0 WARNING, 0 CONVENTION, 5 NIT. CONVERGED. NITs left, for c2b:
  - c2b passes the step-1 pass's demoted names in (demotedOnce lives in one storeBatch call; an earlier c1 extend pass's
    demotion is not seen).
  - seal() can also run twice after a PUT 200 short of floorMs that the extend demotes; the header names only the 412 path.
  - Untested: the refund of a regrant refused before sending, and the "retry after its deadline" regrant arm.
  - A test premise message says W52 where the seal is now THIS_WEEK.
