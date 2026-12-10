---
pre_challenge: true
method: challenge-loop
branch: stdinhint-10649
diff_hash: 3716006e5e564aa3fdacea128b875cac01ec5e7649f95a92a7598fc9fdfaeb20
validation: passed (yarn test:pre-pr on fa4efcc328 at 22:07 CST: 1125 tests, 1116 pass, 0 fail, rc=0; the first run on 87a44a306c was red only on #3628's exit-code-shape rule for the new test file, fixed in the test)
subdir_audit: passed
timestamp: 2026-12-10T04:08:10Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

kosmos#10649: post, msg and reply --stdin read an open pipe nobody wrote to in silence for ever (Mac) or 120 s
(Windows). After 3 s with nothing arrived one stderr line now says it is waiting and how to give the text; the Mac
refuses after 120 s (the Windows limit); notice (jobs) keeps the old read. Four blind rounds alternating Opus and
Sonnet; the last found no BLOCKER and no WARNING. Details in .claude/plans/stdinhint-10649.md.

### Final Ledger

#### Iteration 1 (Opus)
- [WARNING] a present but broken node lost the message --> FIXED (node -e 0 first, else head)
- [WARNING] a slow job feeding notice was cut --> FIXED (notice: no line, no limit)
#### Iteration 2 (Sonnet)
- [NIT] a short write was dropped --> FIXED (write loop)
- [NIT] exit 5 is node's fatal-error code --> FIXED (64)
#### Iteration 3 (Opus)
- [BLOCKER] the #9448 pin counted two readers --> FIXED (three)
- [WARNING] Windows notice showed the line --> FIXED
- [WARNING] a producer silent over 120 s is refused --> DOCUMENTED (refusal names a file; matches Windows)
#### Iteration 4 (Sonnet)
- no BLOCKER, no WARNING; five NITs LEFT (wording, node started twice, by-design limit)
