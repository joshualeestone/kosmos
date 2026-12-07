---
pre_challenge: true
method: challenge-loop
branch: gatesignin-10086
diff_hash: fcca58bc32a540f8494d3b143b1b9e3355f82aaf608a27b30d27fa08849ea32c
validation: passed
subdir_audit: passed
timestamp: 2026-12-05T16:48:25Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 6
**Converged:** Yes (iteration 6 returned no new actionable finding)
**Total findings:** 34 (0 BLOCKERs, 11 WARNINGs, 2 CONVENTIONs, 21 NITs)
**Fixed:** 9 | **Deferred:** 4 (all four are the same trade-off, raised again) | **Asked (awaiting user):** 0

Validation: `yarn test:pre-pr` through the validation helper, clean on the final HEAD 7f6e0353a8 (10:48 CST), and
clean after each round's commit. The first run (before round 1's commit) was recorded failed because I edited the
worktree while it ran; its commands were green.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 7 NITs
**Self-generated:** 0 of the above (no loop commit existed yet)
- [WARNING] tools/staging-agent-online-check.sh:491 - the hold is triggered by what the board under test says about the usual account --> FIXED by stating the cost beside the hold and in the plan (12f09d11ea)
- [WARNING] tools/staging-agent-online-check.sh:511 - with the default out and every other account skipped, the fallback was not reported --> FIXED (12f09d11ea), three cases
- [WARNING] tools/staging-agent-online-check.sh:31 - the header's exit list, the comment above the hold and the CANNOT-TELL sentence did not know the new case --> FIXED (12f09d11ea)
- [NIT] a missing badge read "none" --> fixed ("not given")
- [NIT] rows compared by folder text --> fixed (by position)
- [NIT] a signed-in account listed before a signed-in default is used without a word (raised as a WARNING in iteration 2)
- [NIT] the account line was said with no Claude account --> fixed in iteration 2
- [NIT] "sign-in is gone" at the verdict was too strong --> fixed in iteration 2 ("was not used")
- [NIT] the test header's list of arms --> fixed in iteration 2
- [NIT] the account line repeats on a pass (kept)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION, 2 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 1 (the board-under-test trade-off: DEFERRED, already stated; the PR body says it)
- [WARNING] tools/staging-agent-online-check.sh:503 - a signed-in account listed before a signed-in default: the note was silent about the default --> FIXED (aaff0f5277), two cases
- [CONVENTION] docs/staging-channel.md:62 - the doc did not know the rule --> FIXED (aaff0f5277)
- [NIT] one sanitizer for folder and reason (kept: both are safe for the tab-split output)
- [NIT] the account line repeats on a pass (kept)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above (the doc and plan NITs cite lines of loop commits, but none was acted on as a prose deletion: each was a wording correction checked against a test case)
- [WARNING] tools/staging-agent-online-check.sh:493 - with no row marked default the first row's reading decides the hold --> FIXED by saying so in the doc (c3dad12894); narrowed for real in iteration 5
- [NIT] a comment at the hold on why a default listed later is not a fallback --> fixed
- [NIT] docs/staging-channel.md:82 - when the SIGN-IN line appears --> fixed
- [NIT] tools/promote-channel.sh:756 - the HOLD line did not name the new cause --> fixed
- [NIT] the plan's case count and old verdict wording --> fixed

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION (a note that no em dash was found, nothing to fix), 3 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/staging-agent-online-check.sh:758 - an agent that stays stopped on a fallback account still refuses --> FIXED by deciding it stays 1, saying so in the doc, and a control case (fb6419434f)
- [NIT] DEFAULT_LATER not initialised --> fixed
- [NIT] a comment on the skip branch's coupling to `ok` (not added)
- [NIT] the doc bullet was one long paragraph --> split in iteration 5

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/test-staging-agent-online-check.sh:524 - nothing tested that the hold is the Claude arm's only --> FIXED (7f6e0353a8): an OpenAI first-run question on a fallback machine stays PARTIAL (3); the mutant without the guard turns it red
- [WARNING] tools/staging-agent-online-check.sh:73 - with no default mark, a first row that is merely not signed in made later first-run questions a hold --> FIXED (7f6e0353a8): without a default mark the usual account is the first signed-in row; a control case pins it
- [NIT] no case for that path --> added with the fix
- [NIT] the plan's counts were stale --> fixed
- [NIT] two rows with the same folder text would read oddly in the SIGN-IN line (kept: cosmetic)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 2 WARNINGs, both the iteration 1 trade-off again (the board under test decides hold or refuse on a fallback account; "recording it because it weakens the gate, not because it needs a fix"). DEFERRED: stated in the code, the doc and the plan, and a hold still needs --force --hand-check.
- [NIT] control characters other than tab and newline in a folder name reach the SIGN-IN line (as they already reach the existing lines)
- [NIT] docs/staging-channel.md:78 - the short exit-code list does not repeat the new cause of 2 (it is in the sub-bullet below it)
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | tools/staging-agent-online-check.sh:491 | BRANCH | The hold's trigger is read from the board under test | FIXED | 12f09d11ea (cost stated) |
| 2 | 1 | WARNING | tools/staging-agent-online-check.sh:511 | BRANCH | Tested-anyway path did not name the sign-in | FIXED | 12f09d11ea |
| 3 | 1 | WARNING | tools/staging-agent-online-check.sh:31 | BRANCH | Exit list and comments stale | FIXED | 12f09d11ea |
| 4 | 2 | WARNING | tools/staging-agent-online-check.sh:756 | BRANCH | Same as 1 | DEFERRED | Duplicate of 1; PR body says it |
| 5 | 2 | WARNING | tools/staging-agent-online-check.sh:503 | BRANCH | Default listed later was not named | FIXED | aaff0f5277 |
| 6 | 2 | CONVENTION | docs/staging-channel.md:62 | BRANCH | Doc did not know the rule | FIXED | aaff0f5277 |
| 7 | 3 | WARNING | tools/staging-agent-online-check.sh:493 | BRANCH | No default mark: the first row decides | FIXED | c3dad12894 (doc), 7f6e0353a8 (narrowed) |
| 8 | 4 | WARNING | tools/staging-agent-online-check.sh:758 | BRANCH | Stopped on a fallback account stays 1 | FIXED | fb6419434f (decided, doc, control) |
| 9 | 5 | WARNING | tools/test-staging-agent-online-check.sh:524 | BRANCH | Claude-only guard untested | FIXED | 7f6e0353a8 |
| 10 | 5 | WARNING | tools/staging-agent-online-check.sh:73 | BRANCH | Not-signed-in first row counted as usual | FIXED | 7f6e0353a8 |
| 11 | 6 | WARNING | tools/staging-agent-online-check.sh:493 | BRANCH | Same as 1 | DEFERRED | Duplicate of 1 |
| 12 | 6 | WARNING | tools/staging-agent-online-check.sh:766 | BRANCH | Same as 1, from the build's side | DEFERRED | Duplicate of 1 |
| 13 | 4 | CONVENTION | tools/staging-agent-online-check.sh | BRANCH | "No em dash found" (not a defect) | DEFERRED | Nothing to fix |

### Outstanding questions (ASKED, still unresolved when the run ended)
None.

### NITs (non-blocking, across all iterations)
- [NIT] the account line repeats before the verdict on a pass too (iterations 1, 2)
- [NIT] one sanitizer for folder and reason (iteration 2)
- [NIT] a comment on the skip branch's coupling to `ok` (iteration 4)
- [NIT] two rows with the same folder text read oddly in the SIGN-IN line (iteration 5)
- [NIT] control characters in a folder name (iteration 6)
- [NIT] the short exit-code list in docs/staging-channel.md does not repeat the new cause of 2 (iteration 6)

### Strengths (across all iterations)
- The hold is narrow: Claude arm only, only a first-run question at the end of the window, and every arm that must stay a refusal has a control case (all iterations)
- Board text is cleaned before it reaches the tab- and line-split output; rows are compared by position (iterations 1, 3, 5)
- promote-channel.sh reads only the exit code, so the new lines cannot change a caller (iterations 1, 3, 5)
