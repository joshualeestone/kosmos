---
pre_challenge: true
method: challenge-loop
branch: aptzsh-10658
diff_hash: 99f6c2416cfa29b45a624ca44b59564f21b9c86662b1279a1b01c20ba74be942
validation: passed
subdir_audit: passed
timestamp: 2026-12-10T07:16:40Z
iterations: 12
converged: true
---

## [CHALLENGE-LOOP] Run 2: the fix (run the Linux shell shards on ubuntu-24.04)

**Iterations:** 8 (whole branch every round)
**Converged:** Yes
**Total findings:** 0 BLOCKERs, 11 WARNINGs, 0 CONVENTIONs, 20 NITs, plus one final-validation BLOCKER and one CI red
**Fixed:** 13 | **Deferred:** 0 | **Asked (awaiting user):** 0
Validation: type-check, lint-fix, test:pre-pr (77 test files and the gates) and build PASSED, subdir audit passed, at the final head ccc1ca4afb.
Shape change during the run: iteration 1 also pinned the linux node shares and linux.yml; this PR's CI (run 48488285004)
then failed node linux 1/3 and 3/3 on 24.04 while the shell shards passed, so both went back to ubuntu-latest.

#### Fix iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] .github/workflows/test.yml:325 - the split PR's linux node share runs the same tools step and was left on ubuntu-latest --> FIXED (cc4d186d17)
- [WARNING] plan - other apt-installing jobs not accounted for --> FIXED (cc4d186d17: browser-checks and linux-systemd install tmux/systemd, not zsh; named)
- [NIT] stale present-tense image comments --> acted on (cc4d186d17)
- [NIT] control unverified by the reviewer (measured by me: 40 failures on main's test.yml)
- [NIT] pipeline `|| true` intent (known)

#### Fix iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] plan - the pin gives up 26.04 coverage and the plan did not say so --> FIXED (3bcb29377f)
- [NIT] tools/test-ci-created-url-6742.sh:44 stale image name --> acted on (3bcb29377f)
- [NIT] tools/queued-heavy.sh:96 comment --> acted on (3bcb29377f)
- [NIT] diagnostic costs time on a DNS failure (known, stated)

#### Fix iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs (historical comments)

#### Final validation (between iterations 3 and 4)
- [BLOCKER] final-validation: tools.node-platform-10135.test.js (repo root) still expected the linux node share on ubuntu-latest --> FIXED (37ba17a63f). Missed by three rounds and by my searches, which looked only under tools/ and engine/.

#### Fix iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] plan - overstated the cost (the #9553 logic keeps a stand-in test; what goes is real-binary coverage) --> FIXED (2f42de4f0c)
- [WARNING] plan - no trigger for the unpin; pin would become permanent by default --> FIXED (2f42de4f0c: card stays open, recheck on or after 2026-12-17 by a draft PR reverting the pin)
- [NIT] plan Tests line omitted the root test --> acted on
- [NIT] linux.yml comment stated an inferred failure as observed --> acted on
- [NIT] engine/connect.test.js:3202, tools/shell-shard.js:75 present tense (true in substance on 24.04; not in the diff)

#### Fix iteration 5
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 5 NITs
**Converged** - no new actionable findings.
- [NIT] tools/shell-shard.js:75 present tense (dash on 24.04 too)
- [NIT] plan "capped at 120 s" first mention vs 130 s hard stop
- [NIT] ImageVersion env reasoned, falls back to unknown
- [NIT] external run ids not re-checkable by the reviewer
- [NIT] 40-failure control not re-measured by the reviewer

#### CI red on the PR (between iterations 5 and 6)
- [BLOCKER] run 48488285004: node linux 1/3 (engine/sessionccd-6095.test.js, tmux on 24.04 reads back \$y) and 3/3 (install.connect-pause-4676.test.js) fail on ubuntu-24.04; shell 1/2 and 2/2 pass --> FIXED (7715c3e15e: node shares back on ubuntu-latest)

#### Fix iteration 6
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 3 of the above
- [WARNING] .github/workflows/linux.yml:53 - pinning linux.yml (the node half, and the instrument for tools/node-macos-only.txt) contradicts leaving the node shares on 26.04 --> FIXED (af425c12e0: linux.yml as on main)
- [WARNING] plan - "unblocks every PR" overstated; node shares stay exposed --> FIXED (af425c12e0)
- [WARNING] plan - the cost stated as "no real uutils anywhere", stale once node shares stayed on 26.04 --> FIXED (af425c12e0: cost by event)
- [NIT] tools/shell-shard.js:75 present tense (true on 24.04)
- [NIT] linux.yml header --> acted on

#### Fix iteration 7
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above
- [WARNING] .github/workflows/linux.yml:2 - header still said the shell half runs on ubuntu-latest --> FIXED (ccc1ca4afb)
- [NIT] test.yml tools-step comment wording --> acted on (ccc1ca4afb)
- [NIT] s1/s2 literals guarded only through the LINUX constant
- [NIT] historical ubuntu-latest notes elsewhere
- [NIT] plan's top sections still read as the diagnostic-only posture (the fix section supersedes)

#### Fix iteration 8 (last allowed round)
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Converged** - no new actionable findings. NITs carried to the card, not the branch (a change would need a ninth round):
- [NIT] plan: the 40-failure control is mostly one wiring failure repeated; a sharper mutant (only s1 reverted) fails 9 shard arms
- [NIT] plan and tools/queued-heavy.sh:96: the exposure list omits linux.yml's own zsh install (dispatch and linux-ci-* runs)
- [NIT] plan: not considered: letting a node share continue without zsh, if the node half does not need it

### Run 2 ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | F1 | WARNING | .github/workflows/test.yml:325 | BRANCH | node linux share left exposed | FIXED | cc4d186d17 |
| 2 | F1 | WARNING | plan | SELF | other apt jobs unaccounted | FIXED | cc4d186d17 |
| 3 | F2 | WARNING | plan | SELF | 26.04 coverage loss unstated | FIXED | 3bcb29377f |
| 4 | FV | BLOCKER | tools.node-platform-10135.test.js:216 | BRANCH | root test pins ubuntu-latest | FIXED | 37ba17a63f |
| 5 | F4 | WARNING | plan | SELF | cost overstated | FIXED | 2f42de4f0c |
| 6 | F4 | WARNING | plan | SELF | no unpin trigger | FIXED | 2f42de4f0c |
| 7 | CI | BLOCKER | run 48488285004 | SELF | node shares fail on 24.04 | FIXED | 7715c3e15e |
| 8 | F6 | WARNING | .github/workflows/linux.yml:53 | SELF | linux.yml pin contradicts the node-share call | FIXED | af425c12e0 |
| 9 | F6 | WARNING | plan | SELF | "unblocks every PR" | FIXED | af425c12e0 |
| 10 | F6 | WARNING | plan | SELF | cost stale | FIXED | af425c12e0 |
| 11 | F7 | WARNING | .github/workflows/linux.yml:2 | SELF | stale header | FIXED | ccc1ca4afb |

## Run 1: the diagnostic (converged at 3a742ca0d2, kept for the record)


## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes
**Total findings:** 0 BLOCKERs, 7 WARNINGs, 0 CONVENTIONs, NITs below
**Fixed:** 12 | **Deferred:** 4 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] .github/workflows/test.yml:408 - the dpkg pair had `|| true` on the second command only, under the step's `bash -e` --> FIXED (grouped)
- [WARNING] .github/workflows/test.yml:412 - the verbose update had no time bound and runs before the #8380 repoint --> FIXED (bounded)
- [WARNING] plan / Pass 2 - the diagnostic did not print pins, apt-config, or the source priority table --> FIXED (apt-cache policy with no name, preferences, apt-config, simulated install)
- [NIT] policy of several packages could cut off zsh's entry --> FIXED (60 lines)
- [NIT] the install's own explanation was discarded --> FIXED (`apt-get install -s`)
- [NIT] plan's weakest premise also depends on the image still rolling --> noted

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the timeout added in iteration 1)
- [WARNING] test.yml:416 - `timeout 120 sudo ...` sends TERM only to sudo, no hard kill --> FIXED (`sudo timeout -k 10 120 apt-get update`)
- [WARNING] test.yml:416 - the update rewrites the lists being diagnosed --> FIXED (labelled in the log; not moved to a scratch lists dir, since attempt 2 refetches anyway and a scratch fetch is not the one the install reads)
- [NIT] add os-release, image version, `ls -la` on the lists --> FIXED
- [NIT] `|| true` after a pipeline states intent only --> DEFERRED (harmless)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 2 of the above (caps chosen in iteration 1 and 2)
- [WARNING] test.yml:415 - the lists listing capped at 40 would cut off the release pocket's main index (sorts after -updates and -backports) --> FIXED (200)
- [WARNING] test.yml:409 - `apt-cache policy | head -40` could cut off the main source line --> FIXED (150)
- [NIT] apt-config IndexTargets lines say nothing --> FIXED (Architectures and Default-Release only)
- [NIT] `grep -rh` drops file names --> FIXED (file names kept)
- [NIT] the comment overstated "cannot delay" --> FIXED ("at most 130 s")

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
**Converged** - no new BLOCKER, WARNING or CONVENTION.
- [NIT] `tail -25` on the update could scroll out a Hit line --> DEFERRED (the lists listing and policy cover it)
- [NIT] plan says "capped at 120 s"; the code hard-stops at 130 s --> DEFERRED (the plan's round-2 notes and the code comment say 130 s)
- [NIT] `|| true` after pipelines is intent only --> DEFERRED (as iteration 2)
- [NIT] `apt-cache madison zsh` would add one line --> DEFERRED (policy and install -s imply it)

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | test.yml:408 | BRANCH | dpkg pair partly unguarded under bash -e | FIXED | grouped under one `|| true` |
| 2 | 1 | WARNING | test.yml:412 | BRANCH | unbounded verbose update | FIXED | bounded |
| 3 | 1 | WARNING | plan | BRANCH | pins and config not printed | FIXED | policy, preferences, apt-config, install -s |
| 4 | 2 | WARNING | test.yml:416 | SELF | TERM-only timeout via sudo | FIXED | `sudo timeout -k 10 120` |
| 5 | 2 | WARNING | test.yml:416 | BRANCH | update rewrites the diagnosed lists | FIXED | labelled |
| 6 | 3 | WARNING | test.yml:415 | SELF | lists cap cut the main index | FIXED | 200 |
| 7 | 3 | WARNING | test.yml:409 | SELF | policy cap cut the main source | FIXED | 150 |

### NITs (non-blocking, across all iterations)
- [NIT] `tail -25` on the update (iteration 4)
- [NIT] plan wording 120 s vs 130 s (iteration 4)
- [NIT] `|| true` after pipelines states intent only (iterations 2, 4)
- [NIT] `apt-cache madison` (iteration 4)

### Strengths (across all iterations)
- Runs once, only on the first failed install, inside a collapsed group; a passing run costs nothing
- Cannot end the step or change the retry loop; bounded output and a hard 130 s bound on the one network call
- Prints no secret: apt-config filtered, auth.conf never read
- The plan names its weakest premise: a PR run may land on the old image and print nothing

Validation: pre-pr passed (72 test files and the gates) through queued-heavy; subdir audit passed. YAML parses; `bash -n` passes on the whole retry loop.
