---
pre_challenge: true
method: challenge-loop
branch: sitecheck-7890
diff_hash: 4d593626ffafe0c94075aef7aab90cde531ea1ce67cdf8ab142bdc881f114d0d
validation: focused
subdir_audit: passed
timestamp: 2026-12-05T05:02:34Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

Three blind iterations, opus, sonnet, opus. Iteration 3 found no BLOCKER, WARNING or CONVENTION: converged.
Validation was focused: tools/test-publish-r2-3725.sh (offline fake bucket, all passed) and the tools.*.test.js
files plus engine/win32update and the meta tests (2,132 tests, 0 failures). Three mutants (drop the site reads, drop
-Site from them, $SiteBase = $ServedBase) each fail all three new checks. The live site was measured: both names
answer 307 to the bucket, .NET HttpClient follows them, and the guarded final-URL expression gives the bucket URL.

## [CHALLENGE-LOOP] Ledger

### Iteration 1 (opus)
- [WARNING] FIXED: a site refusal inherited a note saying the files may still be old; it now says the bucket holds
  them and the site's redirect is what to fix.
- [WARNING] FIXED: fake site reads were indistinguishable from /dist reads; they are labelled with the address they
  stand for and the tests assert it (two mutants the tests missed are now caught).
- [WARNING] FIXED: $SiteBase stripped /dist from a test -ServedBase whose prefix ends in dist/; it is now
  installkosmos.com, or the test base under -KeyPrefix, with the no-redirect caveat in the comment.
- [NIT] FIXED: a refusal names where the redirect ended.
- [NIT] FIXED: the site-404 test checks promoted=yes was logged.

### Iteration 2 (sonnet)
- [WARNING] FIXED: a null RequestMessage would have been caught as status 0; guarded, measured on the live site.
- [NIT] FIXED: the redirect suffix is now on -Site reads only, so #6466's NOTICE reads as before.
- [NIT] FIXED: under -KeyPrefix the refusal says it was a direct test read.
- [NIT] FIXED with the -Site scoping: Uri normalisation could add a spurious suffix to other reads.

### Iteration 3 (opus)
- [NIT] DEFERRED: the note says the site serves "them" when only the sidecar failed; the refusal line above it names
  the exact URL that failed, so the operator is not misled about which.
- [NIT] DEFERRED: an unfollowed 3xx (an https to http downgrade) shows its status but not its Location; the site's
  rule is https to https today (measured), and the status alone says the redirect is the fault.
- [NIT] DEFERRED: the fake site cannot serve wrong bytes; the sha comparison is the shared, covered Assert-Served path.

## [CHALLENGE-LOOP] Weakest premise
That the site keeps redirecting both names to the bucket. If Baron's site moves setup.ps1 elsewhere, this check is
what says so, by refusing.
