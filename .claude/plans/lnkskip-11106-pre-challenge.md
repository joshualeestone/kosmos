---
pre_challenge: true
method: challenge-loop
branch: lnkskip-11106
diff_hash: 2a917bdf40e29eae3bb42b9722ad910f6dbdf619f1f68d748664513ad188a632
validation: passed
subdir_audit: passed
timestamp: 2026-12-15T04:56:24Z
iterations: 7
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 7
**Converged:** Yes (iteration 7 raised no new BLOCKER, WARNING or CONVENTION after deduplication)
**Total findings:** 0 BLOCKERs, 12 WARNINGs, 0 CONVENTIONs, 14 NITs
**Fixed:** 10 | **Deferred:** 2 | **Asked (awaiting user):** 0

Final validation (6j) on 9e5d52ad87: 1904 tests, 1711 pass, 0 fail; subdir audit clean. An earlier final run on
fd52867d64 had 2 fails, both fixed before this one: the win32swap source guard now names writeAtomicIfChanged
(113ac2fc3f, with a control that a plain write fails it), and Kosmos.exe was rebuilt and signed from
KosmosLauncher.cs at 113ac2fc3f on the Windows box (9e5d52ad87, verify-launcher OK). Device check on that box
passed, with controls (table on kosmos#11106).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/windows/KosmosLauncher.cs:3028 - the skip rests on GetPath (SLGP_RAWPATH) returning what SetPath stored; only Windows CI shows it --> DEFERRED: fails safe (rewrites as today); named as the weakest premise in the plan; proved by the W-20 probe on Windows CI
- [WARNING] tools/windows/KosmosLauncher.cs:3040 - the compare ignored hotkey and show command, so a user-edited shortcut would no longer be put back --> FIXED (ce5aa12227): GetHotkey and GetShowCmd compared
- [NIT] engine/win32anchor.js:279 - new docblock sat between writeRootsAt's docblock and writeRootsAt --> FIXED (ce5aa12227)
- [NIT] engine/win32anchor.js:296 - return value unused
- [NIT] engine/win32anchor.unchanged-11106.test.js:62 - spy depends on a property lookup at call time

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/windows/KosmosLauncher.cs:3049 - the shell may store a profile path as %LOCALAPPDATA%..., so the compare would always be false --> FIXED (e028682762): SameShortcutPath expands both sides first
- [NIT] engine/win32anchor.js:356 - refreshSandboxRoots says 'wrote' when the roots file was current --> FIXED (e028682762): doc says so
- [NIT] engine/win32anchor.js:353 - shim replacement still unconditional (deliberate, in plan)
- [NIT] engine/win32anchor.js:288 - readFileSync follows a symlink
- [NIT] .claude/plans/lnkskip-11106.md - Change section omitted hotkey and window --> FIXED (e028682762)

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/windows/KosmosLauncher.cs:3059 - hotkey 0 and show 1 assumed as a fresh shortcut's defaults --> FIXED (d890c5e142): Refresh sets both explicitly
- [WARNING] tools/windows/KosmosLauncher.cs:3036 - a skipped shortcut keeps its stored ID list; does it still launch? --> FIXED (d890c5e142): named in the plan's done-when as part of the device check (passed on the Windows box)
- [NIT] engine/win32anchor.js:346, :287; engine/win32anchor.unchanged-11106.test.js:52 (repeats of earlier NITs)

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] tools.win-installer-native.test.js:441 - the probe never exercised a compare clause in the false direction --> FIXED (f49697905d): a run-minimised shortcut is put back and its time moves
- [WARNING] tools/windows/KosmosLauncher.cs:3032 - comment overclaimed that a changed shortcut is put back as before; Run as administrator and other extra data now survive --> FIXED (f49697905d): comment and plan narrowed to the fields Refresh sets, the trade stated
- [NIT] tools/windows/KosmosLauncher.cs:3076 - expansion uses this process's environment
- [NIT] engine/win32anchor.js:288 - unused return
- [NIT] engine/win32anchor.unchanged-11106.test.js:72 - roots file had no mtime assertion --> FIXED (f49697905d)

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above (both cite lines this loop wrote; acted on as doc fixes, not deletions)
- [WARNING] tools/windows/KosmosLauncher.cs:3032 - damaged or stale extra data is no longer healed by a launch --> FIXED (ed1373f61f): stated in comment and plan
- [WARNING] engine/win32anchor.js:355 - the doc did not say the shim replacement stays unconditional --> FIXED (ed1373f61f, 9cf2afe219)
- [NIT] tools.win-installer-native.test.js:449 - WScript Save rewrites other fields
- [NIT] engine/win32anchor.js:288 - unused return

#### Iteration 6
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] tools.win-installer-native.test.js:459 - the new-folder control's time check could not fail (time already moved) --> FIXED (fd52867d64): time reset before the run
- [WARNING] tools/windows/KosmosLauncher.cs:3039 - confirm the W-20 arm ran, not skipped, in the Windows CI log --> duplicate of iteration 1's deferred premise; checked when CI runs
- [NIT] tools/windows/KosmosLauncher.cs:3061; engine/win32anchor.js:328; engine/win32anchor.unchanged-11106.test.js:72

#### Iteration 7
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings (confirmed resolved or deferred):** 2 (extra data kept on a skip: iteration 4 and 5, stated; GetPath premise: iteration 1, deferred to Windows CI). A CONVENTION line said only that the plan file exists.
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | tools/windows/KosmosLauncher.cs:3028 | BRANCH | GetPath round-trip unproven here | DEFERRED | fails safe; Windows CI W-20 probe proves it |
| 2 | 1 | WARNING | tools/windows/KosmosLauncher.cs:3040 | BRANCH | hotkey and show command not compared | FIXED | ce5aa12227 |
| 3 | 2 | WARNING | tools/windows/KosmosLauncher.cs:3049 | BRANCH | %LOCALAPPDATA% stored paths never match | FIXED | e028682762 |
| 4 | 3 | WARNING | tools/windows/KosmosLauncher.cs:3059 | BRANCH | relied on shell defaults for hotkey and window | FIXED | d890c5e142 |
| 5 | 3 | WARNING | tools/windows/KosmosLauncher.cs:3036 | BRANCH | skipped shortcut keeps stored ID list | FIXED | d890c5e142 (device check named, passed) |
| 6 | 4 | WARNING | tools.win-installer-native.test.js:441 | BRANCH | compare clauses never tested false | FIXED | f49697905d |
| 7 | 4 | WARNING | tools/windows/KosmosLauncher.cs:3032 | BRANCH | comment overclaimed what is put back | FIXED | f49697905d |
| 8 | 5 | WARNING | tools/windows/KosmosLauncher.cs:3032 | BRANCH | damaged extra data no longer healed | FIXED | ed1373f61f |
| 9 | 5 | WARNING | engine/win32anchor.js:355 | BRANCH | shim replacement still unconditional, unstated | FIXED | ed1373f61f |
| 10 | 6 | WARNING | tools.win-installer-native.test.js:459 | BRANCH | new-folder time control vacuous | FIXED | fd52867d64 |
| 11 | 6 | WARNING | tools/windows/KosmosLauncher.cs:3039 | BRANCH | confirm W-20 ran on Windows CI | DEFERRED | same premise as #1; read in the CI log |
| 12 | 6j | BLOCKER | final-validation: win32swap guard and #6512 exe order | BRANCH | 2 fails on fd52867d64 | FIXED | 113ac2fc3f, 9e5d52ad87 |

### NITs (non-blocking, across all iterations)
- [NIT] engine/win32anchor.js:288 - writeAtomicIfChanged's return value is unused (iterations 1-5)
- [NIT] engine/win32anchor.unchanged-11106.test.js:62 - the spy depends on a call-time property lookup (iterations 1, 3); the bytes and mtime assertions cover a destructured import
- [NIT] engine/win32anchor.js:288 - readFileSync follows a symlink (iteration 2)
- [NIT] tools/windows/KosmosLauncher.cs:3076 - environment expansion uses this process's variables (iteration 4)
- [NIT] tools.win-installer-native.test.js:449 - WScript Save rewrites other fields in the minimised arm (iterations 5, 7)
- [NIT] tools/windows/KosmosLauncher.cs:3061 - an upgrade from SW_SHOWDEFAULT rewrites once (iteration 6)
- [NIT] engine/win32anchor.unchanged-11106.test.js:72 - files indexed by position (iteration 6)

### Strengths (across all iterations)
- Whole-byte compare, falling through to the old atomic write on any read error or difference (iterations 1-7)
- Tests with controls that can fail: first-run sanity, moved engine, trailing newline, run-minimised, new folder (iterations 2, 4, 6)
- IShellLinkW vtable order and signatures match the SDK; COM released in finally (iterations 2, 4, 6)
- No caller of ensureAnchored reads the anchor files' times (iterations 1, 2, 4, 6)
