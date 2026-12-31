---
pre_challenge: true
method: challenge-loop
branch: poolext-10544
diff_hash: adc296b780983be0e8e7df975ccb1cc0cc01ef1cec808273a2fadcaf2dc2b17d
validation: passed (yarn test:pre-pr 847 tests, 846 pass, 0 fail, 1 skipped, rc 0, on 5b8cbe059e)
subdir_audit: passed (no subdir CLAUDE.md in the diff)
timestamp: 2026-12-31T18:19:01Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes (round 4: 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 5 NITs; the NITs were fixed in c335d47114)
**Findings by round:** in the breakdown below.
**Fixed:** every WARNING and every NIT but those stated below | **Accepted residuals:** listed below | **Asked (awaiting user):** 0

Scope: slice b2 of the poolup plan: /extend and the retention request in engine/backupupload.js. An /extend answer is
read by key (every name in exactly one of extensions and unknown), with plan section 4's checks on each extension:
the exact pool key, the link with its query exactly the SigV4 set plus an empty retention, signing exactly
content-length, content-md5 and host, the body byte for byte kosmos-relay's retention_xml and content-md5 its MD5,
the lock at or after the run's manifest lock and 29 to 39 days from the link's signed start. putRetention classifies
one PutObjectRetention. checkLink gained an emptyQuery argument that no other caller passes. Every pool parser's
another-bucket refusal now carries otherBucket. Nothing calls these yet: slice c wires them, and the coordinator's
KOSMOS_BACKUP_POOL switch is off. Stacked on slice b1 (#12045); rebased onto main after b1 merged.

Validation: yarn test:pre-pr 847 tests, 846 pass, 0 fail, 1 skipped, rc 0, run on 5b8cbe059e.

Every round's fixes were checked with mutants before the next round (red, then restored with cmp clean): the empty
retention value, the floor and the floor's equal edge, the body MD5 and exact body, the signed set, the lock window and
the server's last-day lock, a name left out or twice in unknown, one bucket and one owner per answer, the key epochs,
otherBucket, https to S3 only, the bytes body, RequestTimeTooSkewed only on 400 or 403, AccessDenied alone as expiry,
and the counts.

### Accepted residuals
- A refused /extend answer always reads grantSpent: true, also when every name was unknown and nothing was charged
  (review r1 N6): it errs toward counting room as spent.
- The relay's iso() is assumed to stay whole seconds with a Z: the body is compared byte for byte, so a format change
  there refuses every extension loudly (the run falls through to weekly).
- Round 4 NIT: an all-unknown answer passes with no dates at all, by design (the probe); a regression requiring them
  is caught by the probe test, not by a mutant of each date line.

### Per-Iteration Breakdown (odd rounds opus, even rounds sonnet)
#### Iteration 1
- (0B 3W 3N, 9c54e535f1): tests for one bucket and one owner per answer; otherBucket on every pool parser's another-bucket refusal; tests for a name twice in unknown and the header guards. N6 accepted (above).

#### Iteration 2
- (0B 3W 5N, ccebe51888): the lock equal to the manifest lock accepted; https to S3 only, with the test switch off; an all-unknown moved member; the body sent as bytes (no unlisted content-type); lifetimeMs; counts; two putRetention arms.

#### Iteration 3
- (0B 2W 2N, e2a1612c4b): a key under another epoch than its answer; the server's last-day answer accepted; the epoch check before any date check; RequestTimeTooSkewed a retry only on 400 or 403.

#### Iteration 4
- (0B 0W 0C 5N, c335d47114): the free probe takes a null floor and refuses any extension; absent expires_at reads null; tests for the shortest lifetime, an undici argument code and a 403 RequestTimeout; the timeout comment.
