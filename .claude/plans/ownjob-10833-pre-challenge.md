---
pre_challenge: true
method: challenge-loop
branch: ownjob-10833
diff_hash: 4a015ca75e1bdbff2cd5be7e78d96ef32399c6ed372cfb9215ac15d285f777f8
validation: passed
subdir_audit: passed
timestamp: 2026-12-11T23:24:10Z
iterations: 9
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8 review rounds, then 1 fresh blind reader on the final diff (9 passes).
**Converged:** No. Round 6 found nothing new, but the first design shot then showed the job box unstyled (5876ecea87), and that fix reopened the loop. Rounds 7 and 8 found warnings, now fixed. Round 8 is the cap (Splinter's rule, Liu Kang m9716/m9734), so no round 9 ran. Per the cap rule, one fresh blind reader (opus) read the final diff: no BLOCKER; its two test gaps are fixed.
**Reviewer models:** alternating opus (odd rounds) and sonnet (even rounds); the final reader was opus.
**Validation:** the first run on 090c9aa715 was red with 2 failures (#4474 field sorting, and the browser-check surface gate on the `linkish` token), both fixed in 567b3bf284. The rerun passed on this diff: 6122 tests, 6103 pass, 0 fail, 19 skipped. Subdir CLAUDE.md audit clean.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
- [WARNING] the job box's mic reported to the wrong status line --> FIXED (4480362aa6)
- [WARNING] the voice browser check (V12) did not list the new mic --> FIXED (4480362aa6)
- [CONVENTION] a comment named a test path that does not exist --> FIXED (4480362aa6)
- [NIT] the two hints asked the same thing --> FIXED (4480362aa6)

#### Iteration 2
**Reviewer model:** sonnet
- [WARNING] opening the form did not paint the right box --> FIXED (f972326479)
- [NIT] team-brief refusal wording --> FIXED (f972326479)

#### Iteration 3
**Reviewer model:** opus
- [WARNING] no bound on the job, so later blocks could fail to fit --> FIXED: 32KB JOB_MAX (30ceba5510)
- [WARNING] a comment claimed a check that cannot fire --> FIXED (30ceba5510)
- [NIT] the box logic and the link were untested --> FIXED, test plus negative control (30ceba5510)

#### Iteration 4
**Reviewer model:** sonnet
- [WARNING] the link to the full editor lost the messaging block --> FIXED: an opened but unchanged editor still sends the job (dbdd36b091)
- [NIT] the refusal did not name the bound --> FIXED (dbdd36b091)

#### Iteration 5
**Reviewer model:** opus
- [WARNING] the swarm hint spoke of one agent --> FIXED (7caecfdd59)
- [NIT] the one-{{NAME}} dependency was unpinned --> FIXED, pinned (7caecfdd59)

#### Iteration 6
**Reviewer model:** sonnet
- [WARNING] refusal order --> NOT AN ISSUE: role is checked at 6578, label at 6640, job at 6662, all before any write
- [NIT] trim edge at the bound --> deferred: refuses only at the bound
- 0 new actionable findings

#### Iteration 7 (after the design-shot fix 5876ecea87)
**Reviewer model:** opus
- [WARNING] an import kept words typed in the hidden job box --> FIXED: import clears it (1aa63e8003)
- [WARNING] the body builder was only shape-checked --> FIXED: `ownWords` is a named function the test runs; negative control red (1aa63e8003)
- [CONVENTION] a sentence explaining the working rules, which Josh had removed from this step (#739) --> FIXED: removed, link kept (1aa63e8003)
- [NIT] mic padding comment count; CRLF case in the pin --> FIXED (1aa63e8003)

#### Iteration 8 (cap)
**Reviewer model:** sonnet
- [WARNING] Back and re-pick paths --> NOT AN ISSUE: the box shown always matches what `ownWords` sends
- [WARNING] rename after opening the full editor could drift --> NOT AN ISSUE: both sides use the same "your agent" fallback and the opener rewrite keeps them equal (web/index.html, name handler)
- [WARNING] the size comment overstated the margin --> FIXED (9e1eac33ab)
- [CONVENTION] function extraction regex --> NOT AN ISSUE: a cut function fails loudly as a syntax error

#### Final fresh blind reader
**Reviewer model:** opus
- [WARNING] the Create button's call into `ownWords` was untested --> FIXED: pinned, negative control red (090c9aa715)
- [WARNING] the template's "Make this yours" section speaks to the person --> ASKED: kept on purpose so nothing the agent gets is lost; named in the PR as a ruling for Josh or Liu Kang
- [NIT] a test helper cut a one-line function by luck --> FIXED (090c9aa715)
- [NIT] the composed-size backstop is untested --> deferred: it cannot fire at 32KB, and the comment says it is a backstop
- [NIT] rules pasted into the job appear twice --> deferred: same outcome as pasting them into the full editor

### Negative controls
Each turned its test red, and each file was restored: the engine's job write broken; the link broken; a menu role sending a job; the Create button reading the wrong box.
