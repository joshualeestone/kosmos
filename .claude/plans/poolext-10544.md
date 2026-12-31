# poolext-10544: slice b2 of the poolup Mac upload work (kosmos#10544)

The design is `.claude/plans/poolup-10544.md` (sections 3 and 4 are the rules used here). Slice b1 (#12045, branch
poolput-10544) built the pool grant, PUT and HEAD; this branch is stacked on it (both edit engine/backupupload.js) and
its PR waits for b1 to merge. b3 (/manifest-pool) and c (the walk) follow.

## In this slice (engine/backupupload.js)
- askExtend / parseExtend (kosmos-relay `POST /v1/org/backup/extend`, coordinator/src/backup.rs ExtendResp): every name
  in exactly one of `extensions` (by key, never by position) and `unknown`, nothing else; the answer's epoch and every
  key under it (a moved member reads as otherEpoch); one bucket, the run's if it has one; `retain_until` in the
  coordinator's iso() form, at or after this run's manifest lock (`floorMs`), and 29 to 39 days from each link's signed
  start. `remaining`, `pool_lists_remaining` and `manifests_remaining` (kosmos-relay#1178) are passed on for the walk.
- checkRetention (plan section 4, per extension): the exact pool key under the run's owner; the link as every link
  (checkLink) with the query exactly the SigV4 set plus an empty `retention`; signing exactly content-length,
  content-md5, host; sending only content-md5 (content-length only if equal to the body's); the body byte for byte
  `retentionXml(retain_until)` (kosmos-relay retention_xml) and content-md5 its MD5.
- checkLink: an `emptyQuery` argument (names that must be present with no value). Every other caller passes none, so
  their links still refuse a `retention` parameter (tested, with a control).
- putRetention: one PutObjectRetention, classified extended / nosuchkey / denied / expired / retry / refused, a redirect
  never followed. RequestTimeTooSkewed is a retry here (plan section 3 lists it as transient), unlike putOne.
- engine.reachable.test.js: askExtend and putRetention excused until slice c wires them.

## Not in this slice (next)
- b3: /manifest-pool batches and their outcomes; `pool_count` on the manifest grant.
- c: the extend pass and the walk, which decide what each answer means (403 on some names of an answer is possibly
  absent, on every name an access fault; NoSuchKey makes a CANDIDATE; a quota 429 ends the pool run).

## Decided
- These functions ask, check and classify; none decides an outcome (as b1). "denied" is not "access fault": that needs
  the whole answer, which only the walk has.
- The lock date is the answer's single `retain_until`, checked once against the floor, and per link against its own
  signed start for the 29 to 39 day ceiling.

## Weakest premise
That the relay's iso() stays whole seconds with a Z. The body is compared byte for byte, so any change to that format
on the relay refuses every extension (loudly: the run falls through to weekly), and is a change to ISO_SECONDS here.

## Accepted residuals (reviewed)
- A refused /extend answer always reads grantSpent: true (askSigned's rule), also when every name came back unknown and
  the relay charged nothing (review b2 r1 N6). It errs toward the safe side: the walk counts room it still has as spent.
- The otherBucket flag is now set on every pool parser's another-bucket refusal (extend, pool grant, pool head), so
  slice c can tell a bucket change (rotation, plan section 1) from an access fault without reading the text (r1 W3).
