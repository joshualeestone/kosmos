---
pre_challenge: true
method: challenge-loop
branch: pkgintel-2792
diff_hash: 3f95cc49127183ec9d731ca7047e07d289d67a905b4f22b16fa0ac8067252bc5
validation: passed
subdir_audit: passed
timestamp: 2026-12-17T23:48:58Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes
**Total findings:** 9 actionable or noted (0 BLOCKERs, 8 WARNINGs, 1 CONVENTION-level gap), plus NITs
**Fixed:** 5 | **Deferred:** 4 | **Asked (awaiting user):** 0

Measured on GitHub's Macs, unsigned packages built from this branch: runs 50177094597 and 50181212893.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/build-installer-pkg.sh:133 - Installer may show its own "will run a program" alert on every Mac --> FIXED by measurement: none on Apple silicon, macOS 15 and 26 (b3643c98b2, plan)
- [WARNING] .claude/plans/pkgintel-2792.md:16 - pass condition too loose --> FIXED (b3643c98b2)
- [NIT] heredoc could expand $ or a backtick --> FIXED: the test refuses them (b3643c98b2, 86dce72423)
- [NIT] arch control near vacuous --> FIXED (b3643c98b2)
- [NIT] test header out of date --> FIXED (b3643c98b2)
- [NIT] require-scripts semantics unstated

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/build-installer-pkg.sh:137 - a throw inside the check would refuse every Mac --> FIXED: try/catch lets it through (3e04836eb7)
- [WARNING] tools/build-installer-pkg.sh:137 - a translated process might not see arm64 --> FIXED: sysctl.proc_translated (3e04836eb7)
- [WARNING] .claude/plans/pkgintel-2792.md:20 - the alert question still open --> FIXED: measured, recorded in the plan (3e04836eb7)
- [NIT] Intel reporting hw.optional.arm64 as 0 untested --> FIXED (3e04836eb7)
- [NIT] header does not say the JS is run --> FIXED (3e04836eb7)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] .claude/plans/pkgintel-2792.md:25 - Intel on macOS 26 not seen on screen --> FIXED: re-measured with a minute of photos, and the plan says plainly it is unseen (5bc704f3f6)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 new (3 WARNINGs, each a restatement of a trade the plan already names: fail-open, the test standing in for Apple's runtime, x86_64 listed again)
**Self-generated:** 0
**Converged**: no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | tools/build-installer-pkg.sh:133 | BRANCH | possible "will run a program" alert | FIXED | measured, b3643c98b2 |
| 2 | 1 | WARNING | .claude/plans/pkgintel-2792.md:16 | BRANCH | loose pass condition | FIXED | b3643c98b2 |
| 3 | 2 | WARNING | tools/build-installer-pkg.sh:137 | BRANCH | a throw refuses every Mac | FIXED | 3e04836eb7 |
| 4 | 2 | WARNING | tools/build-installer-pkg.sh:137 | BRANCH | translated process | FIXED | 3e04836eb7 |
| 5 | 3 | WARNING | .claude/plans/pkgintel-2792.md:25 | BRANCH | Intel macOS 26 unseen | FIXED | 5bc704f3f6 (recorded as unseen) |
| 6 | 4 | WARNING | tools/build-installer-pkg.sh:132 | BRANCH | x86_64 listed again re-opens the old path if the check is skipped | DEFERRED | the intended fail-open trade, in the plan |
| 7 | 4 | WARNING | tools/test-pkg-arch-gate-1562.sh:62 | BRANCH | the test stands in for Apple's runtime | DEFERRED | the plan's weakest point; hosted runs cover it |
| 8 | 4 | WARNING | tools/build-installer-pkg.sh:140 | BRANCH | relies on hw.machine for Intel | DEFERRED | reviewer: a note, not a defect |
| 9 | 2 | WARNING | .claude/plans/pkgintel-2792.md:20 | BRANCH | alert question open | FIXED | measured |

### NITs (non-blocking)
- [NIT] tools/build-installer-pkg.sh:144 - the title has no test (iteration 3)
- [NIT] tools/test-pkg-arch-gate-1562.sh:101 - the arch control could also read a multi-value attribute (iterations 2 to 4)

### Strengths
- The check fails toward letting a Mac through: native Apple silicon cannot reach the refusal even if two reads fail (iteration 3)
- The test runs the shipped JavaScript and ties the message to setup.sh's own sentence (iterations 2 to 4)
