---
pre_challenge: true
method: challenge-loop
branch: presenting2-11649
diff_hash: 09b5e761fa7fb67b20228582fe033e1d73b2d39e49c372dc20bfa3a6a42ee95a
validation: passed
subdir_audit: passed
timestamp: 2026-12-21T22:18:31Z
iterations: 8
converged: false
---

## Rebase note

2026-12-22T17:36:22Z: rebased onto main bb802ad194 after #11653 (presenting-11643) merged as a squash, replaying only this branch's 14 commits from 74e8e6d1cf, with no conflicts. The branch's own added and removed lines are identical before and after (sha 802f7332ca70 both sides), so this review covers the same change; diff_hash recomputed. On the new base the browser-check surface gate mapped the blur-list line to 8 more checks: each was run on this branch and passed, and an empty commit carries a per-check trailer. Validation (pre-pr) passed on that head.

## [CHALLENGE-LOOP] Summary

**Iterations:** 8 (the fleet's cap; Splinter's 10-22 rule: past 8 only with a BLOCKER, leftovers to a follow-up card)
**Converged:** No. Round 8 found 2 WARNINGs and no BLOCKER; they and its notes went to kosmos#11652 instead of a 9th round.
**Total findings:** 44 (3 BLOCKERs, 16 WARNINGs, 3 CONVENTIONs, 22 NITs)
**Fixed:** 29 | **Deferred or accepted:** 8 | **To #11652:** 7 | **Asked:** 0

Stacked on presenting-11643 (kosmos#11643); reviewed as `git diff presenting-11643...HEAD`. Rebased onto
presenting-11643 74e8e6d1cf after round 8 (clean, unit 10/10 and the browser check all passed after it).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 0 WARNINGs, 1 CONVENTION, 0 NITs (the round's NITs were not kept in this ledger)
**Self-generated:** 0
- [BLOCKER] web/index.html presentingMask: the new URL pass uncovered the domain of an address inside a link (`?email=bob@corp.com` showed corp.com) --> FIXED (6417fa96cb: needs user:password, stops at ? and #)
- [CONVENTION] web/index.html: the comment did not name the observers that watch text --> FIXED (6417fa96cb)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 3 (the URL pass written in round 1)
- [WARNING] web/index.html presentingMask: a host:port, a bracketed link or a separator before an address fed the URL pass and showed the domain --> FIXED (d98abf8222: neither half may hold a separator or *)
- [WARNING] web/index.html: a raw / in a password showed the user name --> FIXED as documented not-caught (d98abf8222)
- [WARNING] web/index.html: a raw @ in a password showed a first letter --> FIXED later (996e06a053)
- [CONVENTION] web.presenting-11643.test.js: no port, bracket or slash cases --> FIXED (d98abf8222)
- [NIT] punycode trailing hyphen swallowed (safe side) ; comment overstated the host staying readable --> FIXED (d98abf8222) ; plan carried a ~ --> FIXED

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 2
- [WARNING] web/index.html: user:password@host left the host showing, often the domain of an address beside it (and a database URL's host) --> FIXED (8ec4871165: host hidden too)
- [WARNING] web/index.html: the not-caught list missed ; , ' ( ) * which a URL allows raw --> FIXED (8ec4871165)
- [WARNING] .claude/plans/presenting2-11649.md: the safety claim rested on a test that could not catch the host case --> FIXED (8ec4871165: tests for it)
- [NIT] test locked the readable host --> FIXED (inverted) ; plan field list inaccurate --> FIXED ; query masking reads worse --> DEFERRED: hides more, plan's weakest premise

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 1 BLOCKER, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1
- [BLOCKER] web/index.html: a raw @ in a password made the host pass stop early and showed the real host (`***:***@***@host.com`) --> FIXED (8abaabfc6b, 996e06a053: the split-address pass hides the domain after a masked address; tests assert no user, password or domain)
- [WARNING] web/index.html: ftp://a:b@c.com@d.com same class --> FIXED by the same change
- [WARNING] web/index.html: an address in a URL path takes the path's first letter --> DEFERRED: hides more; plan says so
- [NIT] no-domain tests for the raw-@ inputs --> FIXED ; plan not-caught wording --> FIXED ; observers' aria writes asserted not tested --> DEFERRED: the mask is idempotent by test, the observer loop is not separately tested

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 2
- [WARNING] web/index.html: an underscore host or a host with combining marks was partly shown --> FIXED (f6f58e7330)
- [WARNING] web/index.html: an empty user (redis://:secret@host) showed the password's first letter --> FIXED (f6f58e7330)
- [NIT] comment and plan said a raw @ leaves the user showing (it hides it) --> FIXED ; no-scheme user:pass@ not listed --> FIXED (listed) ; no old-vs-new oracle test --> DEFERRED to #11652 class of test work ; readability --> DEFERRED (accepted)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
- [WARNING] web/index.html: the project join code field was not blurred --> FIXED (5ca5ed9780, browser-check arm on and off)
- [WARNING] web/index.html: an address in a URL path hides host and path --> DEFERRED: hides more; plan now says so
- [NIT] bare xn-- label --> DEFERRED (unchanged from #11643) ; comment overstated the domain after a raw @ --> FIXED ; loose substring assertions --> FIXED (exact outputs)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1
- [BLOCKER] web/index.html: a host over 253 characters left its tail on screen, which #11643's mask hid --> FIXED (7451e04555: host taken whole; long-host test)
- [WARNING] web/index.html: the Claude sign-in code field (#fr-conn-code) was not blurred --> FIXED (7451e04555, browser-check arm on and off; render-cloud-signin-4903 run on the branch, 90/90)
- [WARNING] web/index.html: a raw : in a password not listed --> FIXED (listed)
- [NIT] the one-time-code arm reads a probe, not the real fields --> DEFERRED: #stepup-code-in is not in the page until its dialog opens (measured: absent); the probe pins the selector ; readability --> DEFERRED (accepted)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 4 NITs
**Self-generated:** not classified (all went to the follow-up card)
- [WARNING] web/index.html: #acct-gemini-sub-paste and #fr-gemini-sub-paste are not blurred --> kosmos#11652
- [WARNING] web/index.html: a bracketed IPv6 host shows user and password, not only the host --> kosmos#11652
- [CONVENTION] web.presenting-11643.test.js: one test with many assertions; no IPv6, upper-case punycode or upper-case scheme case --> kosmos#11652
- [NIT] upper-case XN-- tail shown ; the comment repeats the plan's not-caught list --> kosmos#11652 ; file names mask from the path start --> accepted (hides more)

### Controls (each run red with its fix removed, green with it)
C22 one-time-code selector removed (4 arms red) ; C23 old URL pass ; C24 looser user:password class ; C25 host left showing ;
C26/C26b lookahead after the host ; C27 * back in the split-address class ; C28 underscore ; C29 user required ;
C30 host without marks ; C31 join code not listed ; C32 the 253 host cap ; C33 sign-in code not listed.

### Validation
Full validation on 8e8c60bd2d (rebased onto presenting-11643 74e8e6d1cf) PASSED: 5089 tests, 5083 passed, 0 failed, 6 skipped; build passed; subdir audit passed.

### Strengths (across all iterations)
- Every reviewer from round 3 on compared the old and new masks on the same inputs (30 to 50 each) and found no input where this branch shows more than #11643 did, apart from the cases fixed above.
- Masking is idempotent on every probe; slow inputs are bounded (hundreds of KB in tens of milliseconds).
- Each new blur target has a browser-check arm on and off.
