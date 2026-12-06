---
pre_challenge: true
method: challenge-loop
branch: pwshpath-10184
diff_hash: 251415c59e8e43b7058c932bb899e75c2ca55a8f14f1784477dec5d5a85a69c5
validation: failed (deferred: #6512 needs Kosmos.exe rebuilt and signed on the Windows PC from this head; every other test passes)
subdir_audit: passed
timestamp: 2026-12-06T05:06:05Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes
**Total findings:** 15 (0 BLOCKERs, 5 WARNINGs, 1 CONVENTION, 9 NITs)
**Fixed:** 9 | **Deferred:** 2 | **Asked (awaiting user):** 0

The branch is stacked on winpath-5358 (PR #10183); reviewers were asked to review only what it adds on top.
Validation stays red on #6512 by construction until Homer rebuilds and signs Kosmos.exe (KosmosLauncher.cs
changed) and tools/windows/cli/kosmos.exe (KosmosCli.cs changed) from this branch.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/windows/cli/KosmosCli.cs:61 - fallback went up a folder whenever kosmos-cli.js was missing, so a damaged bin\ blamed the runtime --> FIXED (4b21a4abd3)
- [WARNING] tools/windows/KosmosLauncher.cs:2714 - a person's Git Bash now runs kosmos.exe, not the shim, and nothing said so --> FIXED (4b21a4abd3, comment and README)
- [NIT] tools/build-kosmos-windows.sh:697 - zip listing did not check bin/terminal/kosmos.exe --> FIXED (4b21a4abd3)
- [NIT] tools/windows/KosmosLauncher.cs:2776 - no check the folder holds kosmos.exe
- [NIT] tools.win-installer-native.test.js:557 - test title and message still said bin\ --> FIXED (4b21a4abd3)
- [NIT] tools.win-installer-native.test.js:286 - uninstall harness seeds the old bin\ shape (deliberate)
- [NIT] tools.win-installer-native.test.js:531 - staging-line pin cannot see a copy through a variable

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the iteration 1 fallback rule)
- [WARNING] tools/windows/cli/KosmosCli.cs:62 - iteration 1's file-based fallback still blamed a nonexistent runtime path from bin\terminal; the test message claimed the opposite --> FIXED (80fd60e8bf, decided by folder name)
- [WARNING] tools/windows/KosmosLauncher.cs:2779 - Path swapped to bin\terminal without checking it exists --> DEFERRED: Kosmos.exe and bin\ arrive in the same zip and update, and the build refuses a zip without the file; reasoning in the plan
- [NIT] tools.win-manifest-sign-3725.test.js:125 - signer test did not pin bin/terminal/kosmos.exe --> FIXED (80fd60e8bf; perturbing the build line turns it red)
- [NIT] engine/win32update.js:90 - REQUIRED_ENTRIES omits the new copy (same reason as bin/kosmos.exe)
- [NIT] tools.win-installer-native.test.js:530 - staging pin blind to a variable path

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION, 3 NITs
**Self-generated:** 1 of the above (README sentence written in iteration 0 then left stale by iteration 2)
- [WARNING] tools.win-installer-native.test.js:622 - the diff removed the only control proving Restricted was in force --> FIXED (a26de13b07, control arm with bin\ on the Path)
- [CONVENTION] tools/windows/README.md:550 - README described a file-based fallback the code no longer has --> FIXED (a26de13b07)
- [NIT] .claude/plans/pwshpath-10184.md:25 - plan's Decision line stale --> FIXED (a26de13b07)
- [NIT] tools/windows/KosmosLauncher.cs:2779 - a typed bin\ still wins in PowerShell --> FIXED (a26de13b07, stated in README)
- [NIT] engine/win32update.js:1896 - rollback to a pre-#5358 build leaves a dead bin\terminal entry --> stated in the plan as accepted

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 1 NIT
**Self-generated:** 0 of the above
- [NIT] tools/windows/cli/KosmosCli.cs:57 - a person's terminal running from bin\terminal can block the updater's move of bin\ briefly (agents already have this)
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | tools/windows/cli/KosmosCli.cs:61 | BRANCH | Fallback misdiagnoses damaged bin\ | FIXED | 4b21a4abd3 |
| 2 | 1 | WARNING | tools/windows/KosmosLauncher.cs:2714 | BRANCH | Git Bash behaviour change unstated | FIXED | 4b21a4abd3 |
| 3 | 2 | WARNING | tools/windows/cli/KosmosCli.cs:62 | SELF | File-based fallback still wrong from bin\terminal | FIXED | 80fd60e8bf |
| 4 | 2 | WARNING | tools/windows/KosmosLauncher.cs:2779 | BRANCH | No existence check before Path swap | DEFERRED | Same zip and update; build refuses a zip without it |
| 5 | 3 | WARNING | tools.win-installer-native.test.js:622 | BRANCH | Restricted control removed | FIXED | a26de13b07 |
| 6 | 3 | CONVENTION | tools/windows/README.md:550 | SELF | README describes old fallback rule | FIXED | a26de13b07 |

### NITs (non-blocking, across all iterations)
- Zip listing check for bin/terminal/kosmos.exe (iteration 1, fixed)
- No check bin\terminal holds kosmos.exe (iteration 1)
- Test title said bin\ (iteration 1, fixed)
- Uninstall harness seeds old bin\ shape, deliberate (iteration 1)
- Staging pin blind to a variable path (iterations 1, 2)
- Signer test did not pin the new file (iteration 2, fixed)
- REQUIRED_ENTRIES omits the new copy (iteration 2)
- Plan Decision line stale (iteration 3, fixed)
- Typed bin\ still wins in PowerShell (iteration 3, documented)
- Rollback leaves a dead entry (iteration 3, accepted in plan)
- Running terminal can briefly block the bin\ move (iteration 4)

### Strengths (across all iterations)
- Migration of a recorded bin\ entry reuses #10183's stale-entry and crash-safe record logic with no new code, and a probe arm seeds exactly that state (iterations 1-4)
- The release signer follows the new cp line through its existing variable rule, so the second exe copy is checked against the commit (iterations 1, 2, 3)
- Path resolution from bin\terminal handles the trailing backslash and resolves the runtime identically to bin\ (iterations 1, 3)
- The source test pins the full content of bin\terminal, so anything PowerShell might prefer over the exe fails it (iteration 3)
- Restricted and RemoteSigned arms plus a control that Restricted refuses from bin\ (iterations 3, 4)
