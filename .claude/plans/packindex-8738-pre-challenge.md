---
pre_challenge: true
method: challenge-loop
branch: packindex-8738
diff_hash: abf1d7ed83e87b3a4df2e0ea5c61cbe57c55b37b0a776126ed1b938604890fb5
validation: passed
subdir_audit: passed
timestamp: 2026-12-22T21:13:47Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8 (Splinter's cap)
**Converged:** No: stopped at the 8-round cap. Round 8 found no BLOCKER; its 3 WARNINGs were fixed (803f5bd430's parent
14dcaf057e and the plan) and not reviewed again.
**Total findings:** 0 BLOCKERs, 19 WARNINGs, 0 CONVENTIONs, 21 NITs
**Fixed:** all 19 WARNINGs and 15 NITs | **Deferred:** 6 NITs (below) | **Asked (awaiting user):** 0

Stacked on walkyield-8738 (d1f7d9e6be, itself on sessionwhole-8738, PR #11724); each reviewer was given only this
branch's commits (`d1f7d9e6be...HEAD`). The diff_hash is against origin/main and so covers all three; this proof is
regenerated after the rebase onto main once #11724 and walkyield merge. Validation: hash abf1d7ed83e8, 1125 tests, 1123
pass, 0 fail (log validation-packindex-8738-1508b.log), after one red on the #1732 Windows-coupling audit (readIndex's
undefined-safe O_NOFOLLOW, now a classified inventory row, 803f5bd430).

Mid-loop scope change (Splinter 14:34): the next try HEADs each reused chunk first; that added the HEAD check, the
relay route it calls (kosmos-relay haveroute-8738, its own loop) and their tests.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
- WARNING plan weakest premise ignored the store's lifecycle rule -> index bound to a day from its first try (born). FIXED 05f90af6b1
- WARNING member key not stored, part-key check untested -> memberKeyId in the file, test of another agent list. FIXED 05f90af6b1, 2nd commit
- NITs: changed part leaves file (readIndex now removes a mismatch), saveIndex result (comment), stale index re-offered (state flag). FIXED

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 5 WARNINGs, 0 CONVENTIONs, 3 NITs
- WARNING no overall deadline on the HEAD check -> 2 minutes, 8 at once. FIXED 7db746268e
- WARNING any unclear answer deleted the index -> kept unless another length. FIXED 7db746268e
- WARNING any https host -> trust stated (the coordinator names every grant host). FIXED (comment)
- WARNING sweeps untested for .index.json -> tests. FIXED 7db746268e
- WARNING lost manifest answer kept the index -> dropped on any resend. FIXED 7db746268e
- NITs: lstat owner check (FIXED), size-not-content wording (FIXED), two Tests sections (FIXED)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
- WARNING a check that stopped early discarded what it confirmed -> reuses the confirmed subset. FIXED 2c3264853d, and
  the file now keeps unconfirmed entries (found by that fix's own test). FIXED 4bf1ec6163
- NITs: keepIndex comment, size bound before parse, stale-flag comment, deadline wording, long line. FIXED

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
- WARNING entries carried across a bucket change -> carried only under the same bucket. FIXED 61318f49aa
- WARNING a 200 with no Content-Length removed the index -> unclear. FIXED 61318f49aa
- NITs: write-side size cap, backupsnapshot comment, read through one fd. FIXED

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
- WARNING keepIndex comment broader than the code; refused-grant arm untested -> comment, test. FIXED 0cfe06f3c5
- WARNING readIndex did not check names and keys -> the snapshot's and coordinator's own rules. FIXED 0cfe06f3c5
- NITs: born/bucket after a drop (FIXED), age margin sentence (FIXED), NODE_TEST_CONTEXT http exception (FIXED: https only, 5dc795e558)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
- WARNING "still the one stored" wording -> size under a random write-once key. FIXED 330ba39aa3
- WARNING credentials in a HEAD link -> refused, tested. FIXED 330ba39aa3
- WARNING the unclear path counts against the cap again, unstated -> stated. FIXED 330ba39aa3
- NITs: born wording, a throw keeps no index, Windows ACL. FIXED (comments)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
- WARNING 8 at once untested; WARNING a second batch of 100 untested -> one 150-chunk test. FIXED 437e9ab9d6
- NITs: throw comment, naming key after a drop, Windows links. FIXED (comments)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
- WARNING born comment said late, code takes it early (safe direction) -> comment and plan. FIXED 14dcaf057e
- WARNING a check that confirmed nothing left gone entries in the file -> the file's bucket used, an all-gone file removed. FIXED 14dcaf057e
- WARNING a stale index's cap cost understated -> stated. FIXED 14dcaf057e
- Stopped: the 8-round cap. These fixes were not reviewed by a further round.

### Deferred (NITs, judged acceptable, recorded on #8738)

- HEAD links forward coordinator-named headers and any https host: the same trust as every upload grant.
- A kept entry proves size under a random write-once key, not content: a same-size swap needs local write access.
- readIndex parses up to 51 MB synchronously, once per try, capped.
- The relay route reuses /read's key check by copy, not a shared helper (relay branch).
- No state re-read before signing HEADs (relay branch): a HEAD reads nothing and moves nothing.
- On Windows a link at the index path is followed and the mode is not checked: the folder's ACL, as for every board secret.

### Perturbations (each turned its test red)

no keepIndex; no org check; no drop on final; no drop on manifest resend (answered and lost); mode not 0600; the old
blanket refusal; no HEAD check; a 404 kept; no length check; a 403 accepted; no part-key check; no member-key check; no
age check; the stale flag ignored; a lost manifest answer kept; no time limit; dropped on every unclear answer; never
dropped; no mode check on read; either sweep without .index.json; the confirmed subset discarded; the file rewritten from
the checked subset; a gone entry left in the file; a missing length read as another length; entries carried across
buckets; the write cap too small; no name check; no key check; any link scheme; links with credentials; no limit on
HEADs at once; a batch of 200; a batch loop that skips; the all-gone file kept.
