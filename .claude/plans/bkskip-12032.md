# bkskip-12032: do not spend a manifest a run when nothing changed; pace grant requests

Card: joshualeestone/kosmos#12032 (assigned by Baron, m19750). Shape approved by Baron (m19752, m19754).

## Measured first
- A second takeSnapshot of an unchanged tree granted a second manifest (manifestsGranted 2, uploaded chunks 0).
- The relay grants 50 manifests a period (backup.rs MEMBER_MANIFESTS_PER_PERIOD) and charges each grant REQUEST;
  one run can send up to 4 (backupupload MAX_REGRANTS 3). Hourly runs spend the 50 by mid-week.

## Shape
- backupsnapshot: contentHash over epoch, member key, naming key id, files, redacted, skipped, skippedNotListed.
  Equal to input.lastSealed (not a hand-over): ok:true, unchanged:true, no seal, no grant. Every answer carries
  manifestAsks (and askedAt when one was sent), counted through backupupload onManifestAsk BEFORE each request.
- backupstate: per period sealed, manifestAsks, askedAt, askedFor ("<epoch>:<memberKeyId>"), validated on read and
  write; withRun adds manifestAsks and sets sealed only on ok && !unchanged.
- backuprun: before the walk, overAllowance:true when manifestAsks + 4 (the reservation) would pass 40, so the count
  never passes 40 (10 of the 50 left); paced:true when askedFor matches and less than 4 hours have passed since
  askedAt. lastSealed is handed on only when askedFor matches. A manifest the coordinator granted in another week
  (chargedPeriod: the next, or the previous when this clock is ahead) is counted in that week's slot.
- backuptick: paced:true neither backs off nor clears said-once reasons.
- personalbackup noteRun: a paced answer leaves the panel note alone (decided: a paced hour is not a try).

## Disclosed
- The count never undercounts: just before its first manifest request a run reserves 4 (the most it can send) on
  disk; a run killed in its manifest step, or whose last write fails, overcounts by up to 4 and waits 4 hours.
- At 40 requests the run answers overAllowance (the coordinator's own refusal shape), not paced.
- The week is the Mac clock's (periodOf(now())), moved to the coordinator's when a chunk grant names another week or a
  manifest is granted in another week. A discarded state file (discardState) resets the count while the relay keeps
  its own; the cap's margin is what covers that.
- A changed tree waits up to 4 hours for its backup (the weakest premise: that 4 hours suits a busy agent).

## Validation 1 (head 0efd09d67d)
- rc=1: the only reds were tools.print-roots-9942.test.js (34 tests, a file this change does not touch). The same
  file alone passes 63/63 in this worktree and on a main checkout: a suite-load or environment red, not this change.
  Re-checked in the final validation.

## Review log
- R1 (opus): 0 BLOCKER, 3 WARNING, 1 CONVENTION, 4 NIT. All addressed but the hash nit:
  - WARNING the count reached disk only with the run's last write (a kill in the manifest step, or a failed write,
    undercounted up to 4): FIXED, backuprun now writes a reservation (MAX_REGRANTS + 1, with askedAt/askedFor)
    before take(); checkpoints keep it; the run's own write keeps the real count (withRun from `p`). A run that
    dies overcounts and waits (the safe way). The #7746 item 5 checkpoint test counts writes by position: moved by one.
    Mutations: no reservation red; reservation kept through the final write red.
  - WARNING the epoch/member arms failed before any hash (an old-key index is refused): FIXED, fresh stores, assert
    ok, not unchanged, and a manifest stored.
  - WARNING nothing tested takeSnapshot's counter link: FIXED, a test whose uploadManifest calls onManifestAsk 1 and 3
    times, on success and failure (mutation: snapshotInner given deps not d, red).
  - CONVENTION contract headers: FIXED (takeSnapshot input and answers, runBackup flags).
  - NIT tests that could not fail: the last backuprun assert now fails if the reservation is kept (above); the upload
    throwing-counter arm asserts ok === true in a bucket of its own (mutation: no try, red).
  - NIT untested edges: added the cap boundary (39 runs, 40 paced) and a new epoch not paced nor handed the old hash.
  - NIT ASKED_FOR_RE took 15 epoch digits: FIXED to backupupload's EPOCH_ID (16).
  - NIT add the bucket and device key to the hash: DECLINED. An unchanged run uploads no chunk, so state.bucket is
    null and the hash would never match; a new device key does not make the older manifest unreadable (it opens
    with the device key it was sealed under).
- R2 (sonnet): 0 BLOCKER, 2 WARNING, 1 CONVENTION, 4 NIT.
  - WARNING a dropped index (staleIndex, another bucket) kept `sealed`, so the next run could answer unchanged with its
    re-uploaded chunks named by no manifest: FIXED in withRun (sealed dropped; the count never). Test; mutation red.
  - WARNING the reservation before the walk made a long first upload killed before any request wait 4 h (10 such kills
    reach the cap): FIXED, takeSnapshot calls deps.beforeManifest after the unchanged check, just before putManifest;
    backuprun reserves there, checkpoints after it keep it (`cur`); a hook that cannot write asks for nothing
    (retryLater). The #7746 checkpoint test's write count is back to its original. Tests: nothing reserved before or
    at an early checkpoint, reserved after; a false hook asks nothing (CONTROL true). Mutations red: hook ignored,
    checkpoint dropping the reservation.
  - CONVENTION the new constants detached poolOn's doc: FIXED (moved above it).
  - NIT the 40 cap answered paced, so the panel kept its old note: DECIDED, the cap answers overAllowance (the
    coordinator's own refusal shape): the tick pauses until the week starts, the panel says it waits.
  - NIT malformed fields: the test now refuses a bad manifestAsks, sealed, askedAt, askedFor, and askedAt alone.
  - NIT plan's undercount disclosure: corrected above.
  - NIT no two-pass test with pacing fields: DECLINED, the reviewer read it correct and each pass reads, paces and
    reserves its own week through the same code the tested pass uses.
- R3 (opus): 1 BLOCKER, 0 WARNING, 0 CONVENTION, 4 NIT.
  - BLOCKER the reservation was written over `p`'s index and bucket (the checkpoint closure writes to disk without
    updating ref.state), erasing every chunk row a personal run's checkpoints had kept; a run killed in its manifest
    step would upload everything again. Measured by the reviewer (5 rows, then 0). FIXED: takeSnapshot hands the
    hook its cumulative `added` and bucket, and the reservation writes them (withRun). Test: rows after the hook =
    the checkpoint's + the new ones, bucket kept; the stub now shares one map as takeSnapshot does (line 1023).
    Mutation (hook writes {}): red.
  - NIT the paced reason said "backed up" for a run that may have failed: reworded.
  - NIT a non-object answer after the reservation dropped it: FIXED (the reserved count and time are carried). Test;
    mutation red.
  - NIT contentHash leaves out the device and proof keys (an unchanged tree after a key change keeps the older
    manifest): DECLINED, as in R1; that manifest still opens under the key it was sealed with.
  - NIT hand-over answers carry manifestAsks: harmless, nothing reads it there.
- R4 (sonnet): 0 BLOCKER, 1 WARNING, 0 CONVENTION, 4 NIT.
  - WARNING a run that sent a request and did not end ok kept the older `sealed`, so a tree that changed back could
    answer unchanged while the newest stored manifest was another: FIXED, withRun drops sealed whenever a request
    was sent (set again only from a stored manifest), and the reservation drops it (a kill after the request). Tests
    for both, CONTROL a failure that sent nothing keeps it; both mutations red.
  - NIT a replayed resend inside askSigned is uncounted: DECLINED, the relay verifies the request once before it
    charges (verify_mac_request_once before backup_grant_manifest, checked in R3), so a replayed one is never charged.
  - NIT a request made across the week boundary counts against the old week: DECLINED, the margin of 10 covers it.
  - NIT a notSent refusal is counted and paced: kept, it errs safe.
  - NIT the tick header did not list paced: FIXED.
- R5 (opus): 0 BLOCKER, 0 WARNING, 0 CONVENTION, 4 NIT. CONVERGED. NITs left as they are (each recorded):
  - the hook does not check its write kept the reservation (a malformed askedAt/askedFor would drop it): unreachable
    today (now() is an integer; epoch and member key id are checked before).
  - a request granted across the week boundary counts against the old week: the margin of 10 covers it (as R4).
  - sealedHash, manifestAsks and askedAt ride the run's answer to the tick: nothing reads or logs them.
  - the "sent no request starts no wait" assert is weak; the reservation tests and the cap and pace boundaries pin
    the same rule from the other side.
- Baron's review on the PR (one blind opus round, head 18b58a18cc): 0 BLOCKER, 3 WARNING, 1 CONVENTION, 4 NIT.
  - W1 the count is keyed by the Mac clock's week; a manifest granted in the coordinator's next week was counted in the
    old one: FIXED, the snapshot's newPeriod failure names chargedPeriod (periodOfKey of the stored key) and backuprun
    counts the run's requests there (its reservation in the old week undone). Tests in both; mutations red. Card
    corrected (it said the Mac clock week was rejected).
  - W2 the cap allowed 43: FIXED, refused when manifestAsks + 4 > 40; boundary 36 runs, 37 refused; mutation red.
  - W3 pool fall-through: Baron's, in his pool plan; no change here.
  - CONVENTION the Shape line said paced at 40: FIXED above.
  - NIT sinceAsk >= 0 untested: test added (a clock set back never paces); mutation red.
  - NIT the snapshot's askedAt used deps.now, which snapshotDeps never passed: FIXED (passed when given).
  - NIT the zero-ask taker returned no askedAt: it returns askedAt: t now.
  - NIT discardState resets the count: disclosed above.
- R6 (sonnet, on Baron's fixes): 0 BLOCKER, 0 WARNING, 0 CONVENTION, 4 NIT.
  - NIT a count moved to the next week left this week's slot unpaced (a clock behind the coordinator's ran again at
    once): FIXED, this week's slot keeps askedAt; test (the next run is paced); mutation red.
  - NIT a grant charged to the next week but refused before the key check (outlastsChunks), or a run killed across the
    boundary, still counts in the old week: DISCLOSED here; one request, the margin covers it.
  - NIT two comments said "none after 40": FIXED.
  - NIT deps.now to the snapshot untested: the next-week test asserts sd.now is the run's clock.
- R7 (opus): 0 BLOCKER, 0 WARNING, 1 CONVENTION, 5 NIT (seven mutations of the last two commits all red, by the reviewer).
  - CONVENTION chargedPeriod missing from takeSnapshot's documented answers: FIXED.
  - NIT the comment said NEXT week; the move covers any other week (a clock ahead): FIXED.
  - NIT a failed final write across the boundary also undercounts the next week: DISCLOSED here (as the kill case).
  - NIT after a move this week's slot got p.sealed back: FIXED (dropped with the move, the safe side).
  - NIT long comment lines rewrapped; the unused leftOut is named as unused.
- R8 (sonnet): 0 BLOCKER, 0 WARNING, 0 CONVENTION, 3 NIT.
  - NIT no test pinned R7's drop of this week's hash on a move: test added (a stored run first, then the move);
    mutation red.
  - NIT the drop depended on askedAt being an integer: FIXED (dropped whatever the time).
  - NIT the plan said "next week" for the move: FIXED ("another week").
- R9 (opus): 0 BLOCKER, 1 WARNING, 0 CONVENTION, 1 NIT.
  - WARNING my R8 test change put a first run in the move test, whose askedFor hid a move dropping askedFor (the R6
    guarantee): FIXED, the move test is back as it was; the hash drop has its own test, with and without a time.
    Mutations red: move without askedFor; drop behind the integer check (R9's NIT); no drop.
- R10 (sonnet, test-only commit): 0 BLOCKER, 0 WARNING, 0 CONVENTION, 0 NIT. CONVERGED. The reviewer ran four
  mutations on a copy: each is caught by exactly one of the two tests (move test: no askedFor, no askedAt; hash test:
  drop behind the integer check, no drop), and a removed move fails both. No vacuous pass.
