# kosmos#10544 poolup slice c1: the extend pass

Parent plan: `.claude/plans/poolup-10544.md` section 3 (EXTEND PASS). Stacked on b3 (`poolmanifest-10544`,
0cd6d3c971). Slice c is split into c1 (this), c2 (the walk) and c3 (the manifest phase), each its own PR.

## In this slice
- `engine/backuppoolextend.js` `extendPass(deps, table, predicted, ctx)`: every predicted name PROVED with a lock before
  the run's manifest lock, asked once, in /extend calls of at most 500; every retention request of an answer sent, one
  at a time, before the next call. 200 journals the new lock (table.prove); `unknown` and NoSuchKey demote at once
  (table.demote, keeping the proved seal); a 403 is
  an access fault, none demoted, when two or more requests are every request of the pass so far and all 403; when
  an answer of two or more is all 403, whatever came before; when the pass also got a NoSuchKey; or when the pass's only
  request answered 403 (the four rules, as engine/backuppoolextend.js's header lists them). Any other 403 is read as
  missing and demoted when the pass ends. Endings: weekly (the full list is engine/backuppoolextend.js's header: transients, a coordinator 5xx or 408, a request never
  sent, a replay, a 401 with no code, a failed journal write, this Mac's own fetch refusing), access, moved (otherEpoch, otherBucket),
  poolOff, member (with its code). What was done before an ending is kept and reported.

## Not in this slice
- Setting accessFaultSince, the 7-day pool-off, the re-gate and the running charge: the caller (c2, d) reads `end` and
  `demoted`.
- The in-walk extend of up to 16 held names (c2) and the manifest phase's stale re-extends (c3).

## Decided
- Its own module, not backupsnapshot.js (1,279 lines): the pass needs no plaintext and no walk state.
- A link's deadline is this Mac's clock at the ask plus the answer's shortest signed life (b2's lifetimeMs), less a
  minute, so a slow run never sends an expired link.

- An access fault is a short explicit list (an answer failing section 4's checks, a coordinator 3xx or other 4xx, a
  retention request refused, or a 403 by the four rules in the header), never a fall-through: the relay's own switch and consent states
  (backup_off, backup_not_in_words, personal_backup_key_pending, org_unpaid, backup_own_bucket_off) end as 'member'
  with their code, and replayed, a 401 with no code (the auth layer, clock included) and a 408 end weekly (review c1 r2
  to r5). Only codes in kosmos-relay's PUBLIC_CODES reach the Mac. Rejected: reading them all as "any other 4xx", which would set
  accessFaultSince when a company merely switches backup off.
- The pass stops at the end of an answer while two or more requests are every request so far and all 403 (review c1
  r2, r7 W1), so a later transient cannot hide a broken policy and no more /extend is spent on it. A single 403 waits
  for the pass end.

- `unknown` and NoSuchKey demotions are kept when the pass then ends (any ending, an access fault too): they are facts
  from the relay and S3 about that name, and the walk's free HEAD settles them (plan section 3's "nothing changed" is
  read as nothing changed for the names the fault is about).
- Review c1 r6 N3: a transient inside an answer still ends weekly, except when a 403 and a NoSuchKey have both been
  seen in the pass: that access fault is certain whatever the rest answers, so it is reported. REJECTED: also treating
  "every request so far answered 403" as access at a mid-answer transient. A later 200 would have made those 403s
  missing (the r1 rule), so it is not yet certain, and the r1 test (a lone 403, then a 503, ends weekly) keeps it.
- Review c1 r6 N4: a bucket holder with no prefix counts as no bucket, so the first answer naming one fixes it.

## Weakest premise
- That the four 403 rules separate a broken policy from missing objects: a 403 is an access fault, none demoted, when two or more requests are every request of the pass so far and all 403; when
  an answer of two or more is all 403, whatever came before; when the pass also got a NoSuchKey; or when the pass's only
  request answered 403 (the four rules, as engine/backuppoolextend.js's header lists them). Any other 403 is read as
  missing and demoted when the pass ends (judged over the pass, not one answer, review c1 r1, r5, r7 W1, N3).
  A single 403 waits for the pass end. The residual: a pass
  whose ONLY request answered 403 reads as access though it may be one missing object, because S3 gives a key that
  cannot list no other sign. So do two 403s that are the first two requests of a pass when every later name would have
  answered 200: unlikely, and it costs one week of the pool, never data. The drill (order of work e) confirms what S3
  answers for a missing key; until then it rests on deploy/backup-account-setup.sh's policy.
