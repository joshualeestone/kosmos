---
pre_challenge: true
method: challenge-loop
branch: poolput-10544
diff_hash: c879fa528fdf2a6bd383856b9ca8c51824579bf98098a6ce6defd4d263207fcd
validation: passed (yarn test:pre-pr PREPR_RC=0, 793 tests, 0 fail (rebased onto main 422bd07d88), on 2d690915a5)
subdir_audit: passed (no subdir CLAUDE.md in the diff)
timestamp: 2026-12-31T13:46:02Z
iterations: 11
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 11
**Converged:** Yes (round 11: 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 0 NITs)
**Findings by round:** in the breakdown below (the counts for rounds 1 and 4 were not recorded; their fixes are in the commits named).
**Fixed:** every BLOCKER, WARNING and CONVENTION, and all NITs but those stated below | **Accepted residuals:** listed below | **Asked (awaiting user):** 0

Scope: slice b1 of the poolup plan: the pool's grant, PUT and HEAD in engine/backupupload.js. A pool-only grant is
checked name by name (key, owner, epoch, bucket, lock, headers, lifetime), a pool 412 is never "stored", pool-head
links are checked by key, and a HEAD proves an object only by ETag AND length against a readable seal. checkLink is
the one url and key rule shared by uploads (checkOne) and pool-head links (checkHead). Nothing calls the pool yet:
slice c and d wire it, and the coordinator's KOSMOS_BACKUP_POOL switch is off.

Validation: yarn test:pre-pr PREPR_RC=0, 793 tests, 0 fail (rebased onto main 422bd07d88), run on 2d690915a5.

Every review round's fixes were checked with mutants before the next round (red, then restored with cmp clean),
named in each round's commit message. Rounds 9 to 11 alone: key counted in bytes and its 1024/1025 edge, the
lifetime minimum, period as text, both directions of the signed-time check, a 5 minute slack, the empty key, each
of the MAX_PER_GRANT, MIN_OBJECT and MAX_OBJECT edges, safe integers for a HEAD length and for remaining.

### Accepted residuals
- askSigned's refusal texts say "grant" for a pool-head request too (shared text, a message only).
- Pool-head parsing follows relay PR #1180's answer shape (epoch, expires_at, heads, unknown), not merged yet.
- parsePoolGrant's and parsePoolHead's own expires_at checks and checkLink's NaN guard are deliberate layers; a
  deletion mutant of either layer survives because the other catches it.
- The "lasts under a minute" refusal stays in words, since backupupload.test.js asserts that text for chunk uploads.
- The 30 s HEAD timeout default is not pinned by a test (pinning it means a 30 s wait); its use is tested with a
  2 s timer raced against headPool.

### Per-Iteration Breakdown (odd rounds opus, even rounds sonnet)
#### Iteration 1
- (counts not recorded, bcf3f5be5a): a moved member reads as otherEpoch from a pool grant and pool-head; epoch required; short head links refused; strong ETags only; local fetch refusals not retried.

#### Iteration 2
- (0B 3W 2N, 0322f32712): tests that can fail on the head link's host and scheme, on the grant's and head's bucket and owner; pool-head never reports a grant spent; pre-send refusals say nothing was asked.

#### Iteration 3
- (0B 0W 0C 3N, 6c04657146): headProves answers proved / mismatch / unreadable (an unreadable 200 is never a rotation); names type-checked before sending; a local head link may have no bucket segment.

#### Iteration 4
- (counts not recorded, a72aa49bf1): exactness cases that keep the count right; no seals is unreadable; period and remaining passed on; a residual stated.

#### Iteration 5
- (0B 1W 2C 4N, ac665bd138): one url checker for uploads and head links (checkLink); named limits; only readable seals compared; remaining checked.

#### Iteration 6
- (0B 4W 3N, f8be1f42b2): tests that can fail on the pool grant's host, expires_at, five-segment key, HEAD timeout and link edges; a non-finite expires_at refused; MAX_KEY_LEN named.

#### Iteration 7
- (0B 2W 2N, 74226aff56): tests for a name in both lists, empty owner segments, the grant's lifetime, a stored ETag's case.

#### Iteration 8
- (0B 1W 6N, 194ad002ca): the values handed on are asserted exactly; key length in bytes; freshNonce; edge tests.

#### Iteration 9
- (0B 1W 4N, 143211b7ff): one key rule in checkLink, tested at its 1024-byte limit; the shortest link sets a pool grant's lifetime; period only as text.

#### Iteration 10
- (0B 1W 4N, ff4c40ae79): both directions of the signed-time check; the accepted MAX_PER_GRANT, MIN_OBJECT and MAX_OBJECT edges; safe integers; an empty chunk key.

#### Iteration 11
- (0B 0W 0C 0N): No issues found at any severity.
