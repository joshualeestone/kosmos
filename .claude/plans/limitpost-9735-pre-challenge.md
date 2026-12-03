---
pre_challenge: true
method: challenge-loop
branch: limitpost-9735
diff_hash: 8b0efc8a5314229249c57e93c14b931ff1b5d34018da4904d0070f882d167d90
validation: passed
subdir_audit: passed
timestamp: 2026-12-03T00:04:08Z
iterations: 7
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 7
**Converged:** Yes
**Total findings:** 20 (0 BLOCKERs, 18 WARNINGs, 2 CONVENTIONs, plus NITs below)
**Fixed:** 14 | **Deferred:** 5 | **Reverted:** 1 (round 3's heldUntil, reverted in round 4) | **Asked (awaiting user):** 0

Final gate (6j): tools/pre-pr.sh on HEAD f25d52ff09: 2373 tests, 2371 pass, 0 fail, 2 skipped, rc 0. A first 6j run on 7efe3553e0 was red on fixture-discipline.test.js (the pausedByLimit test hand-built a card); fixed in f25d52ff09 and rerun green.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/roomhold.js paused release lacked the usage-limit, sign-out and menu checks --> FIXED (9d8b9aa8ab)
- [WARNING] engine/roomhold.js release flushes the whole project, not only noted ids --> DEFERRED: by design, as the cap path; flushOnIdle's gates still apply
- [WARNING] engine/messages.js a post kept when its note could not be written waits forever --> FIXED (9d8b9aa8ab), note written first, failure refuses
- [NIT] notes rewritten once per id; isNamedOurs strictness; plan wording; untested brake and note failure (tests added)

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 2 NITs
**Self-generated:** 1 of the above
- [WARNING] engine/roomhold.js release had no backoff for refusals it does not pre-check --> FIXED (e899a12559), CAP_RETRY_MS backoff; overclaiming comment sentence deleted
- [WARNING] engine/roomhold.js pausedProjects can drop a note while ids are taken out --> FIXED (e899a12559), flushOnIdle notes again on put-back
- [WARNING] engine/messages.js hold fired on any could_not for a limit-paused card --> FIXED (e899a12559), pausedSwarm marker from typingGate
- [CONVENTION] .claude/plans/limitpost-9735.md stale test count --> FIXED (e899a12559)
- [NIT] menu gate untested (test added); no prune after a paused flush

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/messages.js sender not told when a kept post goes --> heldUntil added (4bb3da2ada), REVERTED in round 4; now DEFERRED: the CLI prints no heldUntil for posts, "has it waiting" is accurate
- [WARNING] engine/roomhold.js stale rule may drop a kept post before resume --> DEFERRED: an asked post is never dropped by the 2-hour rule

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 3 of the above
- [WARNING] engine/messages.js heldUntil did not protect an asked post and kept a day of unasked posts for one midnight wake --> FIXED (5e0fd706d5) by reverting it
- [WARNING] engine/roomhold-paused-9735.test.js stale test measured a value that does not decide the outcome --> FIXED (5e0fd706d5), test removed with the revert
- [WARNING] engine/messages.js heldUntil from the wall clock --> moot after the revert
- [WARNING] engine/messages.js ordinary refusal branch put older ids back with no note --> FIXED (5e0fd706d5)
- [NIT] boxEmpty as the cap path (added); plan wording; per-member because sentence (no reader, left out)

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/roomhold.js release passes a card with no swarm block --> DEFERRED: typingGate does not refuse such a card either, so delivering is right; requiring the block would strand posts

#### Iteration 6
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] engine/roomhold.js release did not pre-check the shared quota or the working-at-once cap --> FIXED (7efe3553e0), pausedQuotaFree
- [WARNING] .claude/plans/limitpost-9735.md did not say unasked kept posts are usually dropped as stale --> FIXED (7efe3553e0)
- [NIT] gate named typingGate; comment reflowed (both fixed); pausedProjects read per card per minute (as capProjects)

#### Iteration 7
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs (its one WARNING was round 5's deferred card-with-no-swarm concern, deduplicated)
**Self-generated:** 0 of the above
**Converged**: no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/roomhold.js | BRANCH | release lacked account and menu checks | FIXED | 9d8b9aa8ab |
| 2 | 1 | WARNING | engine/roomhold.js | BRANCH | flush takes the whole project | DEFERRED | by design, as the cap path |
| 3 | 1 | WARNING | engine/messages.js | BRANCH | kept post with an unwritten note | FIXED | 9d8b9aa8ab |
| 4 | 2 | WARNING | engine/roomhold.js | SELF | no backoff on refusal | FIXED | e899a12559 |
| 5 | 2 | WARNING | engine/roomhold.js | BRANCH | note dropped while ids taken out | FIXED | e899a12559 |
| 6 | 2 | WARNING | engine/messages.js | BRANCH | hold on any could_not | FIXED | e899a12559 |
| 7 | 2 | CONVENTION | .claude/plans/limitpost-9735.md | BRANCH | stale test count | FIXED | e899a12559 |
| 8 | 3 | WARNING | engine/messages.js | BRANCH | sender not told when | DEFERRED | CLI prints no heldUntil; wording accurate |
| 9 | 3 | WARNING | engine/roomhold.js | BRANCH | stale drop before resume | DEFERRED | asked posts not dropped by the 2-hour rule |
| 10 | 4 | WARNING | engine/messages.js | SELF | heldUntil harmful for unasked posts | FIXED | 5e0fd706d5 (reverted) |
| 11 | 4 | WARNING | engine/roomhold-paused-9735.test.js | SELF | vacuous stale test | FIXED | 5e0fd706d5 |
| 12 | 4 | WARNING | engine/messages.js | SELF | heldUntil from wall clock | FIXED | 5e0fd706d5 (moot) |
| 13 | 4 | WARNING | engine/messages.js | BRANCH | put-back with no note | FIXED | 5e0fd706d5 |
| 14 | 5 | WARNING | engine/roomhold.js | BRANCH | card with no swarm block released | DEFERRED | typingGate does not refuse it either |
| 15 | 6 | WARNING | engine/roomhold.js | SELF | no quota or cap pre-check | FIXED | 7efe3553e0 |
| 16 | 6 | CONVENTION | .claude/plans/limitpost-9735.md | BRANCH | unasked posts usually dropped, unsaid | FIXED | 7efe3553e0 |
| 17 | 6j | BLOCKER | engine/roomhold-paused-9735.test.js:171 | BRANCH | final-validation: fixture-discipline, hand-built card | FIXED | f25d52ff09 |

### NITs (non-blocking, across all iterations)
- notePaused rewrites the file once per id, as noteCap does (iteration 1)
- the paused and cap release gates repeat a similar chain; a shared helper would keep them aligned (iteration 7)
- pausedProjects reads the .paused file for every card every minute, as capProjects does (iterations 3, 6)
- the re-note on the ordinary refusal branch runs a resolveCard per refusal for a member with held ids (iteration 7)

### Strengths (across all iterations)
- The hold keys on the paused gate's own marker (pausedSwarm), so any other refusal keeps the old behaviour, with a test
- The note is written before the hold and a failed note refuses as before, tested with a directory at the note path
- Every exclusion (a pause the person made, the person's own post, the brake, an unreachable member) has a control test; every "was it typed" assertion reads the recorded tmux pastes
- readNotes/writeNotes shared by .cap and .paused; forget() clears both
- Every guard was perturbed and each perturbation went red
