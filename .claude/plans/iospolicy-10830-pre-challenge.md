---
pre_challenge: true
method: challenge-loop
branch: iospolicy-10830
diff_hash: 6a20860f1da69622c7488e05e7fdbbcd7e524e4ab9f69dd0471d76d7d61d0bc9
validation: passed (focused: the AI policies logic suite 122 of 122; 14 iOS guard and parity test files, 77 of 77; browser-check gate rc 0; surface gate rc 0. No whole-suite local run, per Splinter 11-30; CI runs the suite and the iOS jobs)
subdir_audit: passed (no subdir CLAUDE.md changed)
timestamp: 2026-12-11T17:39:09Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2 blind reviews (Opus, then Sonnet), one reviewer at a time.
**Converged:** Yes. Round 2 raised no BLOCKER and no MAJOR; its cheap MINORs were taken.

Origin column: not looked up per finding, so every row counts as BRANCH, the fail-safe value.

#### Iteration 1 (Opus)
FIXED in 9f9c60f0ec; details in .claude/plans/iospolicy-10830.md.

#### Iteration 2 (Sonnet)
FIXED in 34bef1e47e; converged.

### Final Ledger

| Round | Finding | Outcome |
|---|---|---|
| 1 | [WARNING] the rule sat between the lead and the policies it speaks of, so it read as one of them | FIXED, the rule comes first |
| 1 | [WARNING] the rule not cleared when the computer changes | FIXED |
| 1 | [WARNING] names filtered differently from the page (blank strings) | FIXED, kept as the page keeps them |
| 1 | [WARNING] a providers object with names missing or null read as no rule, bringing back "No policies here yet" | FIXED, none allowed |
| 1 | [WARNING] the page-text check claimed more than it proves | FIXED, relabelled |
| 1 | [NIT] family words from kind alone; no accessibility identifier; untested unread and company states | FIXED |
| 2 | No issues found at BLOCKER or WARNING level | converged |
| 2 | [NIT] names present but not a list read as none allowed | FIXED, no rule |
| 2 | [NIT] the rule kept on a failed load | FIXED, cleared |
| 2 | [NIT] a saved state with an empty list keeps its lead | left: same as without a rule, the board does not send it |
| 2 | [STRENGTH] computer change, cancelled load and late answers handled; each new test needs the new code | |

### Weakest premise
#10826 lands the field as the card describes (`providers: { names, kind }`); its branch is not on origin, so it was not
read. A different shape changes one function.
