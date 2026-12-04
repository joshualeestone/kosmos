---
pre_challenge: true
method: challenge-loop
branch: wnstamps-9841
diff_hash: aab69a75bb8645af0bd3a32867d87b6473c0c21646e87cae085d8bd8d70f4377
validation: passed
subdir_audit: passed
timestamp: 2026-12-04T01:17:42Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8, reviewer models alternating (Opus rounds 1, 3, 5, 7; Sonnet rounds 2, 4, 6, 8), each blind and whole-branch over `origin/wnshipped-9829...HEAD`, nothing pre-cleared.
**Converged:** No. Stopped at the 8-round cap (Splinter's standing usage rule of 2026-10-22: past 8 only with a BLOCKER, leftovers to a follow-up card). No round found a BLOCKER; round 8 found 0 BLOCKER, 2 WARNING, 3 NIT.
**Total findings:** 40 (0 BLOCKER, 15 WARNINGs, 1 CONVENTION, 24 NITs)
**Fixed:** 36 | **Deferred:** 1 | **Kept as decided (reason recorded):** 3 | **Asked (awaiting user):** 0

### Validation
- The repo's own pre-PR selection (tools/pre-pr-tests.js, run from the worktree) on db2c0f6fc9, the final code: 77 test
  files, 704 tests, 703 pass, 0 fail, 0 cancelled, 1 skipped. The six shell guards it names all exit 0.
- The 9 What's New and release-notes test files: 125 tests, 0 fail.
- Mutation checks, each red and then restored: the floor gate, the newer-of-shownIn-and-since rule in filedUnder and
  in stampShipped (both arms), the clamp to the build, the floor-shown stamp rule and its before-stamps count and
  boundary, the resolved sha on every read (package.json, the pool, What's New), the hex-named ref refusal, the tag
  object refusal (and a hex-named annotated tag), the too-short refusal, the tree refusal, the lowercasing, the
  history ref resolved before marking, the platform filter, and the shownIn guard.

#### Iteration 1 (Opus): 2 WARNING, 1 CONVENTION, 3 NIT
- [WARNING] Fixed. A short ref was resolved once but read raw (`<short>:<path>` is ambiguous where `^{commit}` is not; measured on the real repo): the resolved sha everywhere.
- [WARNING] Fixed. Item 1's filing rule was undocumented in filedUnder's docblock: step 2b.
- [CONVENTION] Fixed. Plan wording on the --from case.
- [NIT] Fixed x3: the floor boundary and the minimum length pinned; the filter described as redundant for filing.

#### Iteration 2 (Sonnet): 2 WARNING, 4 NIT
- [WARNING] Fixed. A note could file under a release older than its own since: the newer of shownIn and since.
- [WARNING] Fixed. "Resolved everywhere" only half pinned: a git on PATH that records its arguments, on stamp and --from-history.
- [NIT] Fixed x4: upper-case refs lowercased, a tree sha refusal arm, the comment rewrapped, "never a name" made exact.

#### Iteration 3 (Opus): 1 WARNING, 2 NIT
- [WARNING] Fixed. A later stamp moved such a note before it was written: stampShipped stamps the newer of shownIn and since.
- [NIT] Fixed. neverStamped wording.
- [NIT] Fixed. The plan named which reads are resolved (all of them by round 4).

#### Iteration 4 (Sonnet): 2 WARNING, 4 NIT
- [WARNING] Fixed. A hex-named branch or tag stood in for a sha (rev-parse prefers a name): refused.
- [WARNING] Fixed. The platform filter was not redundant (a retagged note was stamped and counted): kept and pinned.
- [NIT] Fixed x4: the --from comment, a dead condition, the tree refusal no longer says "fetch it", the history ref resolved before anything is read or marked.

#### Iteration 5 (Opus): 2 WARNING, 3 NIT
- [WARNING] Fixed. "shownIn is fixed, so it does not move" was false: shownIn is the latest release it can have shipped in; a hand stamp of an earlier release moves it earlier only, pinned.
- [WARNING] Fixed. The since arm was pinned only where the stamp equals since: a stamp by a later release pinned.
- [NIT] Fixed x3: a comment above the wrong function, the build-clamp wording, the usage line for --ref.

#### Iteration 6 (Sonnet): 2 WARNING, 3 NIT
- [WARNING] Fixed. filedUnder's shownIn guard was unpinned (a hand edit without shownIn would crash every build): pinned.
- [WARNING] Fixed. A note shown at or before the floor moved later when stamped: stamped since or before-stamps.
- [NIT] Fixed x3: the earlier-titles message, tag object and too-short refusals, "resolved once" wording.

#### Iteration 7 (Opus): 2 WARNING, 2 NIT
- [WARNING] Fixed. A hex-NAMED annotated tag was called a tag object and offered the wrong commit: tag object only for its own sha.
- [WARNING] Kept as decided. A note retagged after it was shown can file under the other platform's release: the old rule was earlier still, no such note in the real pool; comments narrowed, premise in the plan.
- [NIT] Fixed. A floor-shown note stamped with since was not named: in the message.
- [NIT] Fixed. Two stale comments.

#### Iteration 8 (Sonnet, final, whole branch): 2 WARNING, 3 NIT
- [WARNING] Deferred. The build syncs read prod's manifest commit unresolved, so a branch or tag NAMED like it would be read instead: prod's manifests carry 40 characters and the repo has no hex-named refs; follow-up card.
- [WARNING] Fixed. The before-stamps count in the floor-shown arm was unpinned: pinned.
- [NIT] Fixed. The floor boundary of that arm pinned (since equal to the floor).
- [NIT] Kept as decided. The recorded "git history at" string is unpinned: a message only.
- [NIT] Kept as decided. A 41+ character hex ref gets the general wording: accurate.

### Final Ledger
| # | Round | Severity | Finding | Outcome |
|---|---|---|---|---|
| 1 | 7 | WARNING | Retagged note files under the other platform's release | Kept (old rule earlier still; premise in plan) |
| 2 | 8 | WARNING | Build sync reads manifest commit unresolved | Deferred (40-char manifests, no hex refs) |
| 3 | 8 | NIT | "git history at" string unpinned | Kept (message only) |
| 4 | 8 | NIT | 41+ character wording | Kept (accurate) |
| - | all | - | every other finding listed above | Fixed |

### Weakest premises (from the plan)
- shownIn does not say which platform's release showed a note, so a retag after showing defeats "never early".
- No test builds a commit and a tree sharing a 7-character prefix; the recorded git arguments show the short form never reaches a <sha>:<path>.
- The build sync's reads at the manifest's commit are not resolved (deferred).

### Rebase onto main 980b2d5e4e after #9840 merged (2026-12-03 21:55 CST)
#9840 went in as a rebase merge, so this branch was moved with `git rebase --onto origin/main caa467002d` (the old #9840 tip): its own 11 commits, no conflicts. Its added and removed lines are byte-for-byte the same as before (compared against the old base's diff). Only index lines and the base changed, so diff_hash was recomputed. The reviewed content is unchanged; no new review round.
