---
pre_challenge: true
method: challenge-loop
branch: winpath-5358
diff_hash: 39ddd6d492120d500eeb24858e8a9f63969dacf35208cc2516e4b7999bd292d5
validation: failed (deferred: only #6512 and #7492, which need Kosmos.exe rebuilt and signed on the Windows PC)
subdir_audit: passed
timestamp: 2026-12-06T04:43:12Z
iterations: 12
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 12
**Converged:** Yes (iteration 12 found only NITs)
**Total findings:** about 40 actionable across iterations 1 to 11 (1 BLOCKER-class ordering issue, the rest WARNINGs and CONVENTIONs), plus NITs
**Fixed:** all actionable findings except those deferred below | **Deferred:** 4 | **Asked (awaiting user):** 0

Validation note: every validation run (iterations 4 to 11) passed every test except two: #6512 (the committed
Kosmos.exe is no older than KosmosLauncher.cs) and #7492 (every string constant of KosmosLauncher.cs is in the
committed Kosmos.exe). Both are red by construction until Kosmos.exe is rebuilt and signed from this source on the
Windows PC (as for #9979 / PR #10002). That is a named ship step in the plan and the PR body, not a code defect.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**Self-generated:** 0
- [WARNING] KosmosLauncher.cs EditedPath: a trailing ";" did not round-trip --> FIXED
- [WARNING] KosmosLauncher.cs AddBinToUserPath: Path written before the Apps entry was opened --> FIXED (open it first)
- [WARNING] KosmosLauncher.cs WriteUserPath: an emptied Path left an empty value --> FIXED (deleted)
- [CONVENTION] tools.win-installer-native.test.js: order check by regex --> FIXED (indexOf)
- [WARNING] tools.win-installer-native.test.js: cmd arm cwd not pinned --> FIXED

#### Iteration 2
**Reviewer model:** sonnet
**Self-generated:** 0
- [BLOCKER] KosmosLauncher.cs Uninstall: Path removed after the Apps entry that records it --> FIXED (moved first)
- [WARNING] tools.win-installer-native.test.js: no end-to-end uninstall probe arms --> FIXED
- [WARNING] tools.win-installer-native.test.js: real-Path control not in finally --> FIXED
- [CONVENTION] KosmosLauncher.cs: header comments did not name the Path entry --> FIXED
- [CONVENTION] tools.win-installer-native.test.js: setx regex matched a substring --> FIXED (\bsetx\b)

#### Iteration 3
**Reviewer model:** opus
**Self-generated:** 1
- [WARNING] RemoveBinFromUserPath: a non-text Path blocked the uninstall --> FIXED (returns null)
- [WARNING] AddBinToUserPath: remembered an entry the person typed --> FIXED (remember only what Kosmos added)
- [CONVENTION] plan: known PowerShell limit missing --> FIXED
- [CONVENTION] KosmosLauncher.cs: comment over-claimed (SELF) --> FIXED (trimmed)

#### Iteration 4
**Reviewer model:** sonnet
**Self-generated:** 1
- [WARNING] Uninstall: a record read error was treated as nothing to remove --> FIXED (fail closed)
- [WARNING] AddBinToUserPath: record written after the Path --> FIXED (before)
- [WARNING] WriteUserPath: length check also on removal --> FIXED (only when growing)
- [CONVENTION] dead kind coercion; unused argument --> FIXED
- [WARNING] test: no partial-uninstall arm --> FIXED
- [CONVENTION] plan contradiction (SELF) --> FIXED

#### Iteration 5
**Reviewer model:** opus
**Self-generated:** 1
- [WARNING] AddBinToUserPath comment: "no moment leaves an entry unrecorded" false on a move (SELF, prose) --> FIXED (claim deleted; record names old and new during a move; crash and mid-move uninstall arms)

#### Iteration 6
**Reviewer model:** opus
**Self-generated:** 1
- [WARNING] a folder with ";" split into two entries; comment "an entry cannot hold ;" false (SELF) --> FIXED (refused; comment corrected)
- [WARNING] a crash could record an entry the person typed --> FIXED (UserPathHas before recording)

#### Iteration 7
**Reviewer model:** sonnet
**Self-generated:** 0
- [WARNING] Apps entry deleted by a cleaner loses the record --> DEFERRED: accepted limit, in the plan
- [WARNING] typed-plus-stale arm missing --> DEFERRED: correct by trace, covered by the interrupted-move arm
- [WARNING] Path problems only under --console --> DEFERRED: same convention as shortcut and Apps entry; PR body says so
- [CONVENTION] long comment lines --> FIXED

#### Iteration 8
**Reviewer model:** opus
**Self-generated:** 0
- [WARNING] a move refused for room left the old entry on the Path --> FIXED (old entries still come off)
- [CONVENTION] two inaccurate comments (probe key, broadcast wait) --> FIXED

#### Iteration 9
**Reviewer model:** sonnet
**Self-generated:** 1
- [WARNING] a move into a ";" folder left the old entry (SELF) --> FIXED
- [WARNING] a quoted entry was not the same folder --> FIXED

#### Iteration 10
**Reviewer model:** opus
**Self-generated:** 1
- [WARNING] interrupted-move arm could not fail (old entry never on the Path) (SELF, test) --> FIXED
- [NIT] ";" message named only the last folder --> FIXED

#### Iteration 11
**Reviewer model:** sonnet
**Self-generated:** 0
- [WARNING] an entry typed with %LOCALAPPDATA% got a second copy --> FIXED (compare expanded)
- [WARNING] no-room arm depends on folder-name lengths, unexplained --> FIXED (comment)

#### Iteration 12
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 7 NITs
**Self-generated:** 0
**Converged** - no new actionable findings.

### Final Ledger (deferred items)

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 7 | WARNING | KosmosLauncher.cs AddBinToUserPath | BRANCH | Apps entry deleted by a cleaner loses the record | DEFERRED | accepted limit in plan |
| 2 | 7 | WARNING | test typed-plus-stale | BRANCH | arm missing | DEFERRED | correct by trace |
| 3 | 7 | WARNING | RefreshWindowsRegistration | BRANCH | Path problem shown only under --console | DEFERRED | existing convention; PR body |
| 4 | 6j | BLOCKER | validation #6512/#7492 | BRANCH | committed Kosmos.exe older than source | DEFERRED | Windows PC rebuild + sign before merge |

### Outstanding questions
None.

### NITs (non-blocking)
- [NIT] a transient first-write failure followed by a successful old-entry removal deletes the record even when Kosmos's own entry is already on the Path (iteration 12)
- [NIT] an existing but empty Path value comes back absent rather than empty (iteration 12)
- [NIT] a folder whose name holds a %NAME% pair would be expanded by Windows (iteration 12)
- [NIT] no REG_SZ seed in the probe arms (iterations 10, 12)
- [NIT] RunInstallerDuties header does not name the Path entry (iteration 12)
- [NIT] a pre-#5358 Kosmos.exe put back by the updater would uninstall without taking the Path entry off (iteration 12)
- [NIT] uninstall probe test has no real-Path control of its own (iterations 10, 12)
- [NIT] broadcast is synchronous on the rare launch that changes the Path (iteration 6; accepted)
- [NIT] concurrent launches race on the Path read-modify-write (iteration 9; accepted)

### Strengths
- Record-before-write ordering is crash-safe at every point traced, with arms for each interrupted state (iterations 8 to 12)
- The Path is read unexpanded, written back as its own kind, never via setx; empty entries and a trailing ";" survive (iterations 6 to 12)
- No arm can reach the runner's real Path: guarded seams, a refusal control, and a before/after real-Path check (iterations 6 to 12)
- C# 5 clean; JS-template escaping correct; no em dashes (all iterations)
