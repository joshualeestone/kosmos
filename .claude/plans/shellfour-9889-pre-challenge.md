---
pre_challenge: true
method: challenge-loop
branch: shellfour-9889
diff_hash: e0690e987113e263d7bdf878f522aa83a5bac65c4777bc4e19805064d5e44d50
validation: passed
subdir_audit: passed
timestamp: 2026-12-09T06:09:55Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes (round 3, whole branch, head 0ee006c20b; then rebased onto main 2026-12-09 with three files resolved by hand, re-reviewed in round 4: nits only)
**Total findings:** 1 BLOCKER, 4 WARNINGs, 0 CONVENTIONs, 18 NITs
**Fixed:** 1 BLOCKER, 3 WARNINGs, 8 NITs | **Deferred:** 1 WARNING (needs the measured runs), 10 NITs | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus (blind)
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
- [WARNING] a hung test would leave a log naming no command: at once, shard logs print only when all have ended --> FIXED: the live switch prints each command's start line as it happens; arms for printed before any shard ends, once, and off without the switch
- [WARNING] four shards would share the one home the cut's shape exports --> FIXED: each shard gets shard-<i> inside that home; arms with and without a platform, untouched without the flag
- [NIT] a red shard's status through the shape was a source grep only --> FIXED: tested by behaviour
- [NIT] the near-limit advice named the wrong knob --> FIXED
- [NIT] "a failed scope" wording --> FIXED: "a scope that wrote nothing"
- [NIT] the log comment on KOSMOS_CI_SHELL_SHARDS --> FIXED
- [NIT] a local run with the switch and a platform now runs where it was refused --> DEFERRED: an explicit ask, named in every shard's line

#### Iteration 2
**Reviewer model:** sonnet (blind, whole branch)
**New findings:** 1 BLOCKER, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
- [BLOCKER] the live switch was exported, so every test the job runs inherited it, and tools/test-shell-parallel-7100.sh would go red ONLY with the repository variable on --> FIXED: read once, unset, passed as a plain shell variable; checked by running the file with the switch inherited (43 arms pass)
- [WARNING] tests that read the machine-wide process table or start fake cuts may see each other four at once on a hosted runner --> DEFERRED: not a code change; this is what the three measured runs must show
- [WARNING] a comment said a shard's supervisor sees its runner gone under the cut's shape --> FIXED: the comment says what it watches
- [NIT] the follower printed any start line --> FIXED: only the shard tool's own
- [NIT] the live arm depended on a sleep --> FIXED: each stub waits for its own live line
- [NIT] kosmos_shell_parallel_stop did not stop the follower --> FIXED
- [NIT] loose start match --> FIXED: anchored

#### Iteration 3
**Reviewer model:** opus (blind, whole branch, head 0ee006c20b)
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 8 NITs
- [NIT] no arm for the follower being stopped, nor for it ending when its parent goes --> DEFERRED
- [NIT] no test pins the workflow's live line or the one-job row's runner --> DEFERRED
- [NIT] cost of a home per shard: lower chance CI reproduces cross-test state in the home --> DEFERRED, stated in the pull request
- [NIT] cut-shape.sh still prints the parent home --> DEFERRED
- [NIT] a cut-off job has four candidates, not one --> DEFERRED, stated in the pull request
- [NIT] stale comments with the switch on --> DEFERRED
- [NIT] a pre-exported AGENT_WORKFORCE_HOME keeps the shard folders --> DEFERRED
- [NIT] time bounds four at once on a hosted Linux runner are unmeasured --> DEFERRED: the three measured runs settle it

#### Iteration 4
**Reviewer model:** opus (blind; the rebase's hand resolution against KOSMOS_CI_NO_MAC_SHELL, and the whole branch)
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 1 NIT
- [NIT] the 70% warning does not name the scope step's `"parallel":"4"` pattern --> DEFERRED: fails toward more jobs, and a test goes red

### Final Ledger

| # | Severity | Finding | Outcome |
|---|---|---|---|
| 1 | BLOCKER | live switch inherited by the tests | fixed |
| 2 | WARNING | hung test names no command | fixed |
| 3 | WARNING | one home shared by four shards | fixed |
| 4 | WARNING | false comment on supervisors | fixed |
| 5 | WARNING | process-table and time-bound tests four at once | open until the measured runs |
| 6 | NIT x18 | 8 fixed, 10 deferred as follow-ups | listed above |

Mutants, each red: wrap removed; platform before shard; platform dropped; home not divided; live lines late; live always on; shape swallowing status; follower prints only when stopped; loose start match; switch not unset; library exports the switch.
Validation: pre-pr passed on the rebased head after round 4 (80 test files and the gates).
Full notes: .claude/plans/shellfour-9889.md
