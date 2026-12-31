# poolput-10544: slice b1 of the poolup Mac upload work (kosmos#10544)

The design is `.claude/plans/poolup-10544.md` (on branch poolstate-10544, PR #12036; its sections 1 and 3 are the rules
used here). Slice a (a1 #12036, a2 #12040, a3 #12041) built the state and the name table. Slice b is backupupload's
requests; this branch is its first part, b1. Independent of slice a (based on main).

## In this slice (engine/backupupload.js)
- askPoolGrant / parsePoolGrant: a pool-only grant (`chunks: []`, `pool: [{ name, size, md5 }]`). Each `pool_uploads`
  entry, in request order, is checked as a chunk's upload (checkOne: MD5, length, write-once, COMPLIANCE 29 to 39 days,
  S3 host, SigV4 query) and must be that name's exact pool key `<org>/<account>/<epoch>/pool/<name>` under the run's
  owner, epoch and bucket. A key an earlier grant gave is allowed (a same-name regrant on expiry returns it), unlike a
  chunk's, because a pool 412 is never read as stored.
- putPool: putOne with the pool's rules: 200 returns its ETag (storedMatches is the circuit breaker), ANY 412 is
  `exists`, never `present`. Today's chunk PUT is unchanged.
- askPoolHead / parsePoolHead (kosmos-relay#1177, `POST /v1/org/backup/pool-head`): every name in exactly one of
  `heads` (by key, never by position) and `unknown`; each link https to S3, the exact pool key, the query exactly the
  SigV4 set, signing only host, at most five minutes, agreeing with expires_at.
- headPool: one HEAD, classified found (ETag, length) / denied 403 / absent 404 / retry / refused (a redirect is never
  followed). headProves: the seal whose MD5 equals the ETag AND whose size equals the length; never the ETag alone.
- engine.reachable.test.js: the six new exports excused until slice c wires them.

## Not in this slice (next)
- b2: /extend and the retention request (section 4's exact checks).
- b3: /manifest-pool batches and their outcomes; `pool_count` on the manifest grant.
- c: the walk, which decides what each answer means (a 403 after a 412 is an access fault, possibly absent before).

## Decided
- These functions ask, check and classify; none decides an outcome. The meaning of a 403 depends on where the walk is
  (plan section 3), so it is the walk's.
- A pool grant names no chunks: the walk asks for pool chunks alone, and an answer with chunk uploads is refused.

## Weakest premise
That kosmos-relay#1177's answer shape (heads with key and url, unknown, expires_at) is what merges: it is an open PR
(#1180). A change there is a change to parsePoolHead and its tests only.

## Accepted residuals (reviewed)
- askSigned's own refusal texts say "grant" ("the grant answer could not be read") for a pool-head request too: the
  text is shared with today's grants and only a message (review b1 round 4).
