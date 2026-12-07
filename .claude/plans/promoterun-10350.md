# promoterun-10350: a promote from the repo that ends on a hold (kosmos#10350)

## Problem
The promote runs from per-version hand copies on Mortals (promote-<V>-{a,b,run,go}.sh). On 0.8.51 phase A exited 0
while promote-channel.sh held (its last command was an echo), so phase B started and waited up to 2 hours for a
go-file; the hold was found 16 minutes later by reading the log.

## Decision
- tools/promote-run.sh takes the version and approved bytes as arguments, runs the same site and byte checks the
  0.8.51 copy ran, runs promote-channel.sh, and on rc 2 or 3 ENDS with exit 20 and a last line
  `PROMOTE-HELD <V>: <gate line>`. No go-file wait; --force --hand-check is a second run.
- promote-channel.sh is unchanged: it already exits 2 (cannot-tell) and 3 (PARTIAL) on a hold. Card item 1 was the
  wrapper's exit, not the tool's.
- No room post from inside the promote (the fleet Mac's watcher reads the last line). Weakest premise: someone
  starts the watcher.
- Not in scope: the wrapper bringing its own checkout up to date (#10232).

## Test
tools/test-promote-run-10350.sh, wired into test:shell. Stand-ins through test seams naming stand-in scripts (KOSMOS_PROMOTE_RUN_CHANNEL, KOSMOS_PROMOTE_RUN_DEPLOY, KOSMOS_PROMOTE_RUN_HOLD, plus KOSMOS_PROMOTE_RUN_LOG; honoured only with KOSMOS_PROMOTE_RUN_TEST=1). Mutant: hold returning 0 reds 4 checks.

## Status
- [x] wrapper, test, runbook paragraph (docs/releasing.md)
- [x] yarn test:pre-pr PASSED; #8195 ratchet fixed
- [x] challenge loop round 1 (opus): deploy now gets KOSMOS_SITE=--site; --commit passed through; a pointer written then a failure is UNFINISHED not REFUSED; REFUSED names the last line; stray local commits stop it (one unpushed promote commit is the recovery path); deploy "already equals LIVE" on a rerun is DONE; SITE_DEPLOY_HOLD must be set (stop otherwise); per-run log; undocumented ~/kosmos-V-keep restore dropped
- [x] round 2 (sonnet): the pushed pointer and /setup are checked against the approved shas on every path (a skipped-gate rerun and a recovered commit included); a recovered commit may carry only the pointer and installer files; commands run as arrays (a path with a space); HOLDING line tested; rc 2 after a write is UNFINISHED
- [x] round 3 (opus): deploy also gets KOSMOS_REPO (its libs came from ~/work/agent-workforce); site must be on main; a recovered commit must carry the Promote-Run trailer (hand-made ones share the subject); the hold is read again before the push; approval in the commit body; setup reaches origin is asserted; missing setup-floor lib is UNFINISHED
- [x] round 4 (sonnet): every verdict is one line (a multi-line gh error broke it); an EXIT trap prints UNFINISHED when no verdict was printed; test seams refused without KOSMOS_PROMOTE_RUN_TEST=1; trailer uses the first 8 of --sha; bash -n in test:shell
- [x] round 5 (opus): header names the release-notes post the deploy makes; the discarded versions.html edit is printed; gates skipped only for a pointer this script committed (a hand-pushed one stops); runbook names the hold-cleared rerun; trap exits 23; --hand-check length checked here; fast-forward, rc 75 and short hand-check tested. DEFERRED: moving the runbook paragraph (it sits beside the hold paragraph it depends on)
- [x] round 6 (sonnet): the hold must name V (a stale one does not count); the hold is read on the repo the site pushes to; the pushed pointers, /setup and setup.sha256 must be byte for byte the approved commit staging files (a forged trailer cannot carry other bytes); tests for a tampered Linux tarball and a wrong /setup
- [x] round 7 (opus): --port passed only when given (KOSMOS_PORT fallback kept); the already-live DONE says it checked no served bytes and published no release notes; the hold must name V as a whole version; one_line keeps word breaks; Linux tarball message says where to get it; fixture origin HEAD is main so the behind test is real; the Mac tarball test restores the Linux one. DEFERRED: a test of the EXIT trap (needs a seam that dies mid-run; the trap is two lines and read by every review); moving the runbook paragraph
- [x] round 8 (sonnet): the hold value is split into words and one must equal V exactly (awk -v had turned the escaped dots back into any-character); test with "9x9y9". DEFERRED: anchoring hold_line on the promote-channel prefix (every exit-2/3 message names HOLD or PARTIAL today); the branch check reading origin/HEAD
- [ ] challenge loop to convergence, PR, CI, merge
- [ ] next promote runs through it (the card closes on that, served)
