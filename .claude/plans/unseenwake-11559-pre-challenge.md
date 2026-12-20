---
pre_challenge: true
method: challenge-loop
branch: unseenwake-11559
diff_hash: 8022707b36205dd18bb31d61d8b0a89244d2bc2fdc34b6d5fff2fe2b3ab241ee
validation: targeted (85 tests across the 9 test files naming builtunseen or taskwake; full suites run in CI)
subdir_audit: passed (no subdirectory CLAUDE.md changed)
timestamp: 2026-12-20T01:09:00Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped after iteration 8 under the standing usage rule from Splinter (10-22 and 10-26): "stop at 8 unless a BLOCKER is open". No BLOCKER was raised in any round. Round 8's one WARNING was fixed, tested and mutation-checked before this proof.
**Total findings:** 13 actionable (0 BLOCKERs, 12 WARNINGs, 1 CONVENTION), plus NITs
**Fixed:** 11 | **Deferred:** 2 (by design, recorded in the plan) | **Asked:** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0
- [WARNING] engine/builtunseentell.js:127 - several-task text offered the date to a reader who only reviews --> FIXED (859e02e7b2)
- [WARNING] engine/builtunseentell.js:117 - "Kosmos asks nothing before" overclaimed --> FIXED (859e02e7b2)
- [NIT] test PR arm could not fail on the kind check --> FIXED (859e02e7b2)
- [NIT] module header did not list the new skip --> FIXED (859e02e7b2)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1
- [WARNING] engine/builtunseentell.js:51 - a builder holding no open part was held back and never told --> FIXED (da5ef4f9d1), then replaced in iteration 3

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 1 NIT
**Self-generated:** 3
- [WARNING] wakeTells copied taskwake's candidate list, but its sweep tells only one --> FIXED (187c525d68): only the agent that set the wake is held back
- [WARNING] name matching differed from taskwake's --> FIXED (187c525d68): the copy was removed
- [WARNING] "Kosmos tells you then" untrue when another holder is told --> FIXED (187c525d68)
- [CONVENTION] plan and comment described the candidate list as who is told --> FIXED (187c525d68)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0
- [WARNING] a builder that sets a date while holding no part is not the one told on the day --> DEFERRED: known trade-off, recorded in the plan; the text promises only what holds (c57112adad)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 2
- [WARNING] the line goes once per mark, so the "does not come before" promise sold nothing --> FIXED (1af7d2b0ed): the text says the wake reminds a holder on that day
- [WARNING] a reviewer's own wake silenced its review line --> FIXED (1af7d2b0ed): only a builder is held back
- [NIT] no test for a person's wake --> FIXED (1af7d2b0ed)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING (plus one duplicate of iteration 4's deferral), 0 CONVENTIONs, 1 NIT
**Self-generated:** 0
- [WARNING] a past but not yet met wake no longer holds the line, so two messages can arrive close together --> DEFERRED: the safe direction, recorded in the plan (dfdf533ffd)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION, 2 NITs
**Self-generated:** 0
- [WARNING] offering a date would silently replace a pending pull request, branch or file wake --> FIXED (32fa984a78): no date is offered while the task already waits
- [NIT] a person's wake makes the offered command fail --> FIXED (32fa984a78)
- [CONVENTION] plan's Change section stale --> FIXED (32fa984a78)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1
- [WARNING] a met wake the person set is still theirs, so the offered command fails --> FIXED (77f6907f24)

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/builtunseentell.js:127 | BRANCH | date offered to reviewers | FIXED | 859e02e7b2 |
| 2 | 1 | WARNING | engine/builtunseentell.js:117 | BRANCH | "asks nothing" overclaim | FIXED | 859e02e7b2 |
| 3 | 2 | WARNING | engine/builtunseentell.js:51 | SELF | partless builder never told | FIXED | da5ef4f9d1 |
| 4 | 3 | WARNING | engine/builtunseentell.js:57 | SELF | candidate list is not who is told | FIXED | 187c525d68 |
| 5 | 3 | WARNING | engine/builtunseentell.js:59 | SELF | name matching differs | FIXED | 187c525d68 |
| 6 | 3 | WARNING | engine/builtunseentell.js:129 | SELF | "tells you then" | FIXED | 187c525d68 |
| 7 | 3 | CONVENTION | .claude/plans/unseenwake-11559.md:35 | SELF | plan claim | FIXED | 187c525d68 |
| 8 | 4 | WARNING | engine/builtunseentell.js:82 | BRANCH | setter without a part not told | DEFERRED | trade-off, plan |
| 9 | 5 | WARNING | engine/builtunseentell.js:121 | SELF | once-per-mark promise | FIXED | 1af7d2b0ed |
| 10 | 5 | WARNING | engine/builtunseentell.js:83 | SELF | reviewer's own wake | FIXED | 1af7d2b0ed |
| 11 | 6 | WARNING | engine/builtunseentell.js:15 | BRANCH | past unmet wake | DEFERRED | safe direction, plan |
| 12 | 7 | WARNING | engine/builtunseentell.js:121 | BRANCH | date replaces a pending wake | FIXED | 32fa984a78 |
| 13 | 7 | CONVENTION | .claude/plans/unseenwake-11559.md:13 | BRANCH | stale Change section | FIXED | 32fa984a78 |
| 14 | 8 | WARNING | engine/builtunseentell.js:95 | SELF | met person wake | FIXED | 77f6907f24 |

(Origin was read by inspecting which commit introduced the cited mechanism, not by a scripted blame run; treat it as approximate.)

### NITs (non-blocking, open)
- [NIT] `--at "YYYY-MM-DD HH:MM"` is read in the board's time zone, the existing wake command's rule (iterations 1, 8)
- [NIT] a past but not yet met wake counts as waiting for the date offer for that moment (iteration 8)

### Strengths (across all iterations)
- `wakeLater` is strict (kind, met, finite, future) and each condition has a test arm that goes red without it (iterations 1 to 8).
- The hold-back is narrow and fails toward sending: only a builder that set a timed wake is held back (iterations 5 to 8).
- The command named in the text exists with these arguments on both CLIs, and "within a year" matches the wake limit (every round).
