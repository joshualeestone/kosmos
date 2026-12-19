---
pre_challenge: true
method: challenge-loop
branch: revealwait-11333
diff_hash: 828e9904b3aab129633cc757989c76a63368e4950a27df05ab2569e579209c89
validation: passed
subdir_audit: passed
timestamp: 2026-12-17T18:17:00Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3 (fresh, blind reviewers)
**Converged:** Yes. Round 3 led to no change: one finding repeated an earlier one, the other three were read against the code and deferred with the reasons below.
**Total findings:** 8 (0 BLOCKERs, 7 WARNINGs, 1 CONVENTION, not counting the repeat), plus NITs
**Fixed:** 3 | **Deferred:** 5 | **Asked (awaiting user):** 0

The branch was rebased twice after the rounds (#11320 merged, then 0.8.64), without conflicts. Commits are cited by their present shas. The validation and the page check ran after the last rebase, on bcd2194c50.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] docs/browser-checks/render-firstrun-reasons-11254.js (chatgptTwoReads): a fixed 120 ms wait was left in the "two slow reads" arm; a slower machine would pass it wrongly --> FIXED (10b306a3a5: it waits until the page has been handed every late answer)
- [WARNING] docs/browser-checks/render-firstrun-reasons-11254.js (settled): a move that comes after more than four still frames is missed --> DEFERRED: the page asks for one frame and its scroll is not animated. The plan names this as its weakest part
- [WARNING] docs/browser-checks/render-firstrun-reasons-11254.js (lateFrames): the control with frames held back needs the line out of view to begin with --> DEFERRED: if that stops being true the control fails, and prints the reading
- [CONVENTION] .claude/plans/revealwait-11333.md: the fault is on Linux, and no Linux run was recorded --> FIXED (runs made in a Linux container and recorded in the plan)

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] docs/browser-checks/render-firstrun-reasons-11254.js (FRAME_DELAY): the late frames did not reach the Settings arms, which open their own page --> FIXED (d1c3a40769: set in the script both pages load)

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 1 (the "did not move" arms would miss a late move: the same concern as the second finding of iteration 1)
- [WARNING] docs/browser-checks/render-firstrun-reasons-11254.js (settled): does the page ask for its frame first for Grok and Muse too? --> DEFERRED: every caller of frRevealReason was read; each writes the words and asks for the move in the same task
- [WARNING] docs/browser-checks/render-firstrun-reasons-11254.js (lateFrames): held frames might block the opening steps --> DEFERRED: that would be an error, never a pass, and every run passes
- [WARNING] docs/browser-checks/render-firstrun-reasons-11254.js (lateFrames): the held-frames list stays set if an arm throws --> DEFERRED: a throw ends the whole check with exit code 1, so no later arm runs with it
**Converged**: nothing to fix.

### Final Ledger

| # | Iter | Category | File | Origin | Description | Status | Resolution |
|---|------|----------|------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | render-firstrun-reasons-11254.js | BRANCH | Fixed 120 ms wait in the two-slow-reads arm | FIXED | 10b306a3a5 |
| 2 | 1 | WARNING | render-firstrun-reasons-11254.js | BRANCH | A move after four still frames is missed | DEFERRED | One frame asked for, no animation; named in the plan |
| 3 | 1 | WARNING | render-firstrun-reasons-11254.js | BRANCH | Held-frames control needs the line out of view at first | DEFERRED | Fails loudly with its reading |
| 4 | 1 | CONVENTION | plans/revealwait-11333.md | BRANCH | No Linux run recorded | FIXED | Runs made, in the plan |
| 5 | 2 | WARNING | render-firstrun-reasons-11254.js | BRANCH | FRAME_DELAY missed the Settings arms | FIXED | d1c3a40769 |
| 6 | 3 | WARNING | render-firstrun-reasons-11254.js | BRANCH | Order of frames for Grok and Muse | DEFERRED | All callers read: same task |
| 7 | 3 | WARNING | render-firstrun-reasons-11254.js | BRANCH | Held frames might block opening | DEFERRED | An error, not a pass |
| 8 | 3 | WARNING | render-firstrun-reasons-11254.js | BRANCH | Held list left set on a throw | DEFERRED | A throw ends the check, exit code 1 |

### Outstanding questions
None.

### NITs (non-blocking, across all iterations)
- [NIT] No try/finally around the held frames; the README row does not mention the scroll position (iteration 1)
- [NIT] "Every reading" was too wide a claim, and the STILL_FRAMES comment (iteration 2, both done)
- [NIT] A missing line gives a vague message; late runs are slow; one plan table row was out of date (iteration 3, the row is updated)

### Strengths (across all iterations)
- It waits for rest, not for "in view", so a page that moves late or twice is not waved through
- The order holds: the page asks for its frame before the check does
- The control holds frames back instead of slowing them, so a busy machine cannot change its answer
- The plan names its own weakest part

### Validation on bcd2194c50
Page check 206 of 206 at normal speed and 206 of 206 with late frames (Mac, Chromium and WebKit); full validation and subdirectory audit clean.
