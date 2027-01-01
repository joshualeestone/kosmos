---
pre_challenge: true
method: challenge-loop
branch: whichcomputer-10826
diff_hash: baeae8cff449061a255707fd50b20627e08930de4edc6e275a0c2538025de119
validation: passed
subdir_audit: passed
timestamp: 2026-12-12T15:17:28Z
iterations: 10
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8 blind rounds plus one post-cap blind reader (9 reviews)
**Converged:** No. Round 8 returned no new actionable finding (its one warning repeated round 7's, verified and recorded), but the first final validation then failed (an untested-export guard), so the 8-round cap rule applied (Splinter 12-11, m9729): one fresh blind reader (opus), whose findings were fixed, then validation. Past 8 rounds only for an open BLOCKER; none was open after the reader, so converged: false per that rule.
**Total findings:** 21 (0 BLOCKERs, 12 WARNINGs, 0 CONVENTIONs, 9 actioned NITs) plus 1 synthetic final-validation BLOCKER
**Fixed:** 19 | **Deferred:** 3 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0
- [WARNING] engine/macmodel.js:33 -- a failed read cached for the life of the process --> FIXED (34f799e5aa: retried after a wait, async read)
- [WARNING] engine/orgrollup.js:354 -- body field `model` confusable with agents[].model --> FIXED (34f799e5aa: computerModel, both repos)
- [NIT] engine/orgrollup.js:992, CLAUDE.md:127 -- "no status or model" wording --> FIXED (34f799e5aa)
- [NIT] engine/orgrollup.js:858 -- sibling rollups omit the model, undecided in plan --> FIXED (plan line)
- [NIT] engine/orgenroll.js:303 -- phrase not anchored to "the" --> FIXED (34f799e5aa)
- [NIT] engine/macmodel.js:13 -- MODEL_SHAPE accepts any letters --> DEFERRED then FIXED in iteration 4

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
- [WARNING] engine/orgrollup.js:1062 -- model read on ticks that send nothing --> FIXED (4fe68c5599: read only for a send)
- [WARNING] engine/orgrollup.js:1063 -- an injected read that throws could abort the tick --> FIXED (4fe68c5599: try/catch, test)
- [NIT] plan -- first phrase mention lacked "the" --> FIXED
- [NIT] engine/macmodel.js:36 -- dead stdio option --> FIXED
- [NIT] test -- cross-repo phrase pin --> DEFERRED: the coordinator repo is not reachable from these tests; its own test pins the served line

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0
- [WARNING] engine/orgrollup.js:872 -- sendOthers does not strip computerModel --> FIXED (9a1f3cf621, test with CONTROL)
- [WARNING] engine/macmodel-10826.test.js -- real sysctl path never exercised --> FIXED (9a1f3cf621, macOS-only real read)
- [NIT] orgenroll.js negation comment, test title, header phrase, double require, overlapping reads --> FIXED (9a1f3cf621, shared in-flight read)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
- [WARNING] engine/macmodel.js:12 -- MODEL_SHAPE lets "Josh1,2" through --> FIXED (5e225ea3c0: Apple prefixes only, both repos)
- [NIT] retry window one hour --> FIXED (10 minutes)
- [NIT] shared-clock nit, coordinator-side pin --> no change needed

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 (the real-read test written in iteration 3)
- [WARNING] engine/macmodel.js:47 -- a clock gone back keeps the model out --> FIXED (80be959ac4, test)
- [WARNING] engine/macmodel-10826.test.js:213 -- real-read test red on a non-Apple VM --> FIXED (80be959ac4: raw read checked, VM answer null)
- [NIT] change-send test, comment citing the coordinator test --> FIXED; o.run/o.exec overlap and process note --> no change

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0
- [WARNING] engine/orgenroll.js:306 -- a mention in passing or a negation counts as consent --> FIXED (d2b2a37e14: the line must start with the phrase, both repos)
- [WARNING] engine/macmodel.js:12 -- "kept for the life of the process" vs tick children --> FIXED (comment)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
- [WARNING] engine/orgenroll.js:306 -- board and coordinator phrase must match --> DEFERRED: both read on 2026-12-11 and found to be the same test; recorded in the plan with the coordinator's pinning test
- [WARNING] engine/macmodel-10826.test.js:58 -- hand-copied usage regex --> FIXED (fa55e0bb1a: real NAMES_USAGE)
- [NIT] negated line through the tick, change-send comment --> FIXED (fa55e0bb1a)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 actionable (one WARNING, the same cross-repo phrase concern as iteration 7, deduplicated)
**Self-generated:** 0
**Converged at 6d** -- then final validation failed:
- [BLOCKER] final-validation: engine.reachable.test.js -- resetKept exported, tested, reachable from nowhere --> FIXED (73a783c7b2: resetModelForTests, excused)

#### Post-cap blind reader (iteration 9)
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0
- [WARNING] engine/orgenroll.js:306 -- "the model of this computer's agents" counts as consent (apostrophe is a word boundary) --> FIXED (5575c8ed59: not followed by a letter, digit or apostrophe, both repos, tests)
- [NIT] engine/macmodel-10826.test.js:144 -- an assertion that cannot fail --> FIXED (5575c8ed59)
- [NIT] engine/macmodel-10826.test.js:204 -- temp root without cleanup --> FIXED (5575c8ed59)
- [NIT] long comment lines; inFlight shared across test exec seams --> not changed

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/macmodel.js:33 | BRANCH | failed read cached forever | FIXED | 34f799e5aa |
| 2 | 1 | WARNING | engine/orgrollup.js:354 | BRANCH | field name confusable | FIXED | 34f799e5aa |
| 3 | 2 | WARNING | engine/orgrollup.js:1062 | BRANCH | read on ticks that send nothing | FIXED | 4fe68c5599 |
| 4 | 2 | WARNING | engine/orgrollup.js:1063 | BRANCH | a throwing read aborts the tick | FIXED | 4fe68c5599 |
| 5 | 2 | NIT | test | BRANCH | cross-repo phrase pin | DEFERRED | coordinator unreachable here |
| 6 | 3 | WARNING | engine/orgrollup.js:872 | BRANCH | siblings not stripped | FIXED | 9a1f3cf621 |
| 7 | 3 | WARNING | engine/macmodel-10826.test.js | BRANCH | real read untested | FIXED | 9a1f3cf621 |
| 8 | 4 | WARNING | engine/macmodel.js:12 | BRANCH | shape too loose | FIXED | 5e225ea3c0 |
| 9 | 5 | WARNING | engine/macmodel.js:47 | BRANCH | clock gone back | FIXED | 80be959ac4 |
| 10 | 5 | WARNING | engine/macmodel-10826.test.js:213 | SELF | real read red on a VM | FIXED | 80be959ac4 |
| 11 | 6 | WARNING | engine/orgenroll.js:306 | BRANCH | negation counts as consent | FIXED | d2b2a37e14 |
| 12 | 6 | WARNING | engine/macmodel.js:12 | BRANCH | cache comment | FIXED | d2b2a37e14 |
| 13 | 7 | WARNING | engine/orgenroll.js:306 | BRANCH | phrase must match the coordinator | DEFERRED | both sides read, same test, plan |
| 14 | 7 | WARNING | engine/macmodel-10826.test.js:58 | BRANCH | hand-copied usage regex | FIXED | fa55e0bb1a |
| 15 | 8 | BLOCKER | engine.reachable.test.js | BRANCH | final-validation: untested export guard | FIXED | 73a783c7b2 |
| 16 | 9 | WARNING | engine/orgenroll.js:306 | BRANCH | possessive counts as consent | FIXED | 5575c8ed59 |

### Outstanding questions (ASKED, still unresolved when the run ended)
None. The consent line itself is Josh's to approve (card comment 7639308500); this PR does not go to the merge pool before his OK.

### NITs (non-blocking, across all iterations)
- Long comment lines in engine/macmodel.js and engine/orgrollup.js (iterations 8, 9)
- o.run and o.exec are two test seams (iterations 5, 6)
- The read's failedAt uses the time before the read, up to 2 s early (iteration 8)
- inFlight is shared whatever exec a test passes (iteration 9)

### Strengths (across all iterations)
- Only `sysctl -n hw.model` is read, by absolute path with a timeout; ComputerName, host name, serial and hardware ids are never touched, and the hardware-read guard still passes (every iteration)
- The model is checked against Apple's prefixes twice, at the read and in build() (iterations 4 to 9)
- Read only for a send and only under words naming it; out of the change signature, so no fleet-wide change send on ship day (iterations 2 to 9)
- Tests carry controls: zero reads under other words, the CONTROL that the other Kosmos was sent, the CONTROL that a change send is a change (iterations 3 to 9)

### After the proof (06652fe62c)
The coordinator's full suite refused the proposed consent line for naming a platform ("such as Mac mini or MacBook Pro"; the desktop app runs on Windows too). The examples were dropped there, and this branch's test copy of the line follows it. Test-only change, no code change on the board side; revalidated below. The revised line is on the card for Josh (issuecomment-7641778763).

### Validation
Final: tools validation helper, stack=typescript (type-check, lint-fix, test:pre-pr 1023 tests 1022 pass 0 fail 1 skipped, build) passed, hash 20836f174831 (revalidated after 06652fe62c). This is the scoped pre-PR set; CI runs the rest.

### After CI went red (91079e6e35, rebased onto origin/main 12-12)
CI on ae2b3e4e77 failed the platform guard (tools.node-platform-10135.test.js, tests 3 and 4, on node linux 1/3 and windows shard 4): engine/macmodel-10826.test.js has one test skipped off a Mac (the real `sysctl` read) and was not in tools/node-macos-only.txt. Fix: one entry under "Green on ubuntu only by skipping" ("1, 0", listed by reading). Control: with the line removed the guard fails the same two tests; with it, 10 of 10 pass. The branch was also rebased onto origin/main (456 commits behind; clean, no conflicts).

#### Fresh blind reader on the fix (iteration 10)
**Reviewer model:** opus (Liu m9831: reviewers on Opus 5.5 or Sonnet 5.5 only)
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0
- [STRENGTH] the node-macos-only entry: right section, accurate counts, precedent-matching note, sorted
- [NIT] engine/orgenroll.js:307 -- NAMES_MODEL lookahead uses ASCII `\w`; coordinator may read words as Unicode (unmeasured; the coordinator serves the line itself)
- [NIT] engine/macmodel.js:9, engine/orgrollup.js:995, plan -- lines past the block's wrap width
- [NIT] engine/macmodel-10826.test.js:51 and :105 -- the consent line written twice (LINE, MODEL_LINE)
- [NIT] engine/macmodel-10826.test.js:2, :13-14 -- tmpscope plus its own SANDBOX cleanup
- [NIT] engine/macmodel.js:52 -- failedAt stamped at read start (up to READ_MS early)
NITs left as recorded. converged stays false (the 8-round cap above still applies to this run).

Validation after the fix and rebase: validation helper (queued-heavy turn 09:15) VALIDATION rc=0, AUDIT rc=0, test:pre-pr 1065 tests 1064 pass 0 fail. Scoped pre-PR set, not the full suite; CI runs the rest. Hash baeae8cff449.

### Rebase, 2027-01-01 (Angel, adopting from Kano)

Rebased onto kosmos main 7b2502215f (clean, 15 commits). Focused tests 91/91. Blind review of the rebased diff (opus):
0 BLOCKER, 0 WARNING, 0 CONVENTION, 3 NIT: the comments said any negation is refused while the anchor stops only a
leading one (fixed: comments now say so, with the reason); the model rides change sends too (as the tick comment says;
the coordinator accepts either); one long header comment line (left). The review loop rule now runs until a round has
no BLOCKER, WARNING or CONVENTION (the 8-round cap is withdrawn): this round is that round. Validation on the fixed
head through the queue: typescript stack, test:pre-pr 1082 tests, 1081 pass, 0 fail, 1 skipped, build, PASSED
(hash 00bf7f4efbff). The diff_hash in the header predates the rebase.
