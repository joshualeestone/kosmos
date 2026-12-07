---
pre_challenge: true
method: challenge-loop
branch: linuxbrowser-10376
diff_hash: 141e52b3eca4d81f46e654286e8d882645d3e2ef5bb0e03be564e0880b5ca693
validation: passed
subdir_audit: passed
timestamp: 2026-12-07T21:37:25Z
iterations: 9
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8 (Opus and Sonnet alternating, each blind)
**Converged:** No. Stopped at the 8-round cap (Splinter's review-loop usage rule: at most 8 rounds unless a BLOCKER is open). No BLOCKER is open: the one raised (round 3) was fixed in that round.
**Total findings:** 50 (1 BLOCKER, 18 WARNINGs, 6 CONVENTIONs, 25 NITs)
**Fixed:** 34 | **Deferred or decided:** 16 | **Asked (awaiting user):** 0

Final validation (6j) on ac91c2879c with a clean tree: PASSED, 728 tests, 727 pass, 0 fail (typescript stack, hash
8c394bb7bfd6). engine/agentbrowser.test.js: 51 pass on this Mac; 46 pass, 5 skipped (Mac-only arms) with
process.platform faked as linux. tools/test-supervisor-agentbrowser-3633.sh: all passed. Every fix that changed
behaviour was checked with a mutant that turns at least one test red.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 2 CONVENTIONs, 4 NITs
- [WARNING] engine/agentbrowser.js: no python3 retried as a network fault --> FIXED, terminal (a8e4e099d3)
- [WARNING] engine/agentbrowser.js: apt line fails off Ubuntu 24.04, no restart said --> FIXED (a8e4e099d3)
- [WARNING] engine/agentbrowser.test.js: kickInstall wiring untested on linux --> FIXED (a8e4e099d3)
- [WARNING] Linux orphan sweep off --> DEFERRED to the card (stays off until measured)
- [CONVENTION] Mac-only comments, `mac` variable --> FIXED, byPath (a8e4e099d3)
- [CONVENTION] Linux arm64 fetched the server tree for nothing --> FIXED, told at once (a8e4e099d3)
- [NIT] chmod on the raw-joined path --> FIXED (a8e4e099d3)
- [NIT] shellKey not idempotent --> FIXED (a8e4e099d3)
- [NIT] python3 skip probe may pop a dialog --> DEFERRED (test Macs have the tools)
- [NIT] package list unverified --> DEFERRED (read from NEEDED; pinned by a table test in round 8)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] helpers default to the bare CPU on Linux --> FIXED, shellKey() default (aaa131fca3)
- [WARNING] --version proof is weak --> DECIDED, limit stated (as on the Mac)
- [NIT] unpacker decision written twice --> FIXED, one table, run-tested (aaa131fca3)
- [NIT] detached comments --> FIXED (aaa131fca3)
- [NIT] musl/fonts --> musl FIXED in round 4, fonts in round 7
- [NIT] Mac/Windows unchanged --> no change needed

#### Iteration 3
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 3 WARNINGs, 2 CONVENTIONs, 2 NITs
- [BLOCKER] engine/agentbrowser.test.js: CPU-default test fails on a Linux runner --> FIXED (eeeb9e47f3)
- [WARNING] Chromium sandbox off on Linux (Playwright default) --> DECIDED, stated in code and on the card
- [WARNING] orphan sweep comment read as covering Linux --> FIXED (eeeb9e47f3)
- [WARNING] proof weaker than the Mac's --> DECIDED (as iteration 2)
- [CONVENTION] stale test title and skip text --> FIXED (eeeb9e47f3)
- [CONVENTION] arm64 reason misleading --> FIXED (eeeb9e47f3)
- [NIT] stray " . " in the message --> FIXED (eeeb9e47f3)
- [NIT] small Mac changes --> DECIDED, named in the plan

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 new WARNINGs (2 repeats), 1 CONVENTION, 4 NITs
- [CONVENTION] supervisor shell test Mac-only --> FIXED, runs on Linux x64 (5f8b7c6ec6)
- [NIT] stale Mac comments --> FIXED (5f8b7c6ec6)
- [NIT] missing library costs a re-download --> FIXED in round 5 (checked before the download)
- [NIT] musl/no loader retried --> FIXED, terminal on Linux (5f8b7c6ec6)
- [NIT] NEEDED list claim --> DEFERRED (named in the commit message)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 new WARNINGs (2 repeats), 1 CONVENTION, 4 NITs
- [WARNING] supervisor test listed macOS-only in CI --> FIXED, `both:` (f0ba2aa2b9)
- [WARNING] Cloud image lacks libraries; 120 MB per restart --> FIXED in part, checked before the download (f0ba2aa2b9); cloud-init is a relay follow-up
- [CONVENTION] default unpacker untested inside ensureShell --> FIXED (f0ba2aa2b9)
- [NIT] ENOENT misread when the shell file is missing --> FIXED (f0ba2aa2b9)
- [NIT] ditto ENOENT terminal on a Mac --> FIXED in round 7 (Linux only)
- [NIT] wording --> FIXED (f0ba2aa2b9)
- [NIT] python3 from PATH --> DEFERRED (same user, zip pinned)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 6 NITs/CONVENTIONs
- [WARNING] library check re-judged an installed shell; LD_LIBRARY_PATH --> FIXED (684d3425aa)
- [WARNING] apt line could not fix every library the check names --> FIXED (684d3425aa)
- [WARNING] shell test used the runner's real ldconfig --> FIXED, seamed (684d3425aa)
- [CONVENTION] CLAUDE.md browser row --> FIXED (684d3425aa)
- [NIT] shell test wording --> FIXED (684d3425aa)
- [NIT] "dry run" wording --> FIXED (684d3425aa)
- [NIT] bare CPU on Linux picks the Mac key --> DEFERRED (callers pass keys; default is the host key)
- [NIT] Mac unknown CPU early return --> DECIDED
- [NIT] pin not re-hashed by the reviewer --> DEFERRED (measured from the download)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 6 NITs
- [WARNING] shared /tmp output folder on Linux --> FIXED, per-account name (6b9ab56950)
- [WARNING] no fonts in the apt line --> FIXED (6b9ab56950)
- [NIT] ditto ENOENT terminal on a Mac --> FIXED, Linux only (6b9ab56950)
- [NIT] #8929 and shim node arms Mac-run --> DEFERRED (bash test covers Linux)
- [NIT] python3 probe dialog --> DEFERRED (as iteration 1)
- [NIT] 32-bit-only library passes the check --> DEFERRED (one download, then said once)
- [NIT] pin test checks constants --> DEFERRED (values measured from the download)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 3 NITs
- [WARNING] os.userInfo() throws with no passwd entry --> FIXED, process.getuid() (ac91c2879c)
- [NIT] shell-macos-only.txt header count --> FIXED (ac91c2879c)
- [NIT] link members not refused --> FIXED, refused and tested (ac91c2879c)
- [NIT] libraries and packages not cross-checked --> FIXED, table test (ac91c2879c)

### Weakest premise
That the pinned Playwright MCP drives this shell on a real Ubuntu 24.04 computer the way it does on a Mac. Every
Linux path here is tested by seams and a faked platform; nothing has loaded a page on a real Linux machine.

### Iteration 9 (sonnet, after CI): one commit, 28f76c5ab4
CI on the PR went red on the branch's own tests: the Linux shell shard (tools/test-supervisor-agentbrowser-3633.sh read
the output folder without the uid that outputName() adds on Linux) and two engine arms on Windows (no process.getuid;
no Unix file modes). Fixed: the shell test computes the expected name the way outputName() does; the two arms skip on
Windows with the reason. Controls, each able to fail: getuid deleted and the skip removed throws "process.getuid is not
a function"; uname faked to Linux x86_64 on a Mac reds the shell check. The blind round on that commit found no
BLOCKER, WARNING or CONVENTION; one [NIT] (two skip expressions in different styles), left as is. Final validation on 28f76c5ab4 (clean tree): PASSED, hash 141e52b3eca4. The round-8 cap was
exceeded by one round because a CI red on the branch's own tests is a blocker on the PR.
