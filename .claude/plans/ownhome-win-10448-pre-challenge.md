---
pre_challenge: true
method: challenge-loop
branch: ownhome-win-10448
diff_hash: 016f5fbe23aa003bfbdd21fd33f1b65a87b0b63a2000900ce297e46069bb3fe6
validation: failed (helper unavailable on this box: no npm/yarn on PATH for the repo type-check step, a stub for plain JavaScript and C#; validated instead by tools.win-launcher-ownhome-10448.test.js 10/10 (a probe compiled beside the launcher; controls: the pre-review-1 site-only check fails 2 tests, one reserved name dropped fails 1, no own address tells nothing), tools.win-launcher-native.test.js 30/30 (WebView2 registry with the new completion handler; #7492 exe strings after the rebuild), tools.win-launcher-workers-8909 2/2, tools.win-taskbar-badge-3996 14/14, tools.win-launcher-download-say-7403 9/9, tools/windows/verify-launcher.ps1 OK on the signed exe, and the policy tests fixture-discipline, no-name-refs-3071, engine.reachable, windows-tests-1777, win32-separator-guard, windows-coupling-audit-1732, tmpscope-first-9104 all green; once with an 8.3 TEMP)
subdir_audit: passed
timestamp: 2026-12-08T15:12:01Z
iterations: 2
converged: true
---

**After round 2:** its two comment/plan NITs were taken (72bd50b6fc), then Kosmos.exe was rebuilt from that source,
signed and verified (3e08ba6ae6, a binary only). No source line changed since the round-2 review except those NITs.

## [CHALLENGE-LOOP] Summary

**Iterations:** 2
**Converged:** Yes
**Total findings:** 2 (1 BLOCKER planned, 1 WARNING, 0 CONVENTIONs, 7 NITs)
**Fixed:** 2 | **Deferred:** 0 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**New findings:** 1 BLOCKER, 1 WARNING, 0 CONVENTIONs, 4 NITs
- [BLOCKER] tools/windows/Kosmos.exe not rebuilt, so the feature would ship in source only and verify-launcher would fail --> FIXED as planned (3e08ba6ae6): rebuilt from 72bd50b6fc, signed (Valid, Kosmos Agent Manager, Inc.), verify-launcher.ps1 OK
- [WARNING] KosmosLauncher.cs HomeComputerScript — Kosmos Plus service sites (community, docs, api, checkout...) were told this computer's host; the Mac refuses them --> FIXED (0cab371fe9): IsKosmosPlusComputer with KosmosPlusReservedLabels, the Mac's list as one spaced string, pinned name for name; service-label rows for page and own address
- [NIT] "Every mode" comment overstated (no mode chosen returns first at the commit) --> taken (0cab371fe9)
- [NIT] ExecuteScript's own HRESULT dropped --> taken (noted through NoteHomeComputer)
- [NIT] page read from get_Source, not the committed navigation --> taken as a comment
- [NIT] the test's TOLD built with a replace --> taken (a literal)

#### Iteration 2
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Converged** — no new actionable findings.
- [NIT] HomeComputerScript's comment named the pre-review-1 rule --> taken (72bd50b6fc)
- [NIT] the plan's "every mode" line --> taken (72bd50b6fc)
- [NIT] the address file is read on the UI thread (a redirected AppData on a dead share would wait) --> left, as the Mac does; recorded in the plan

### Final Ledger

| # | Iter | Category | File:Line | Description | Status | Resolution |
|---|------|----------|-----------|-------------|--------|------------|
| 1 | 1 | BLOCKER | tools/windows/Kosmos.exe | exe not rebuilt from the changed source | FIXED | 3e08ba6ae6 |
| 2 | 1 | WARNING | tools/windows/KosmosLauncher.cs | service sites told this computer's host | FIXED | 0cab371fe9 |

### Outstanding questions (ASKED, still unresolved when the run ended)
- None.

### NITs (non-blocking, across all iterations)
- Taken: mode comment, HRESULT note, get_Source comment, TOLD literal, the stale rule comment, the plan's mode line.
- Left: the synchronous address read on the UI thread (reason above).

### Strengths (across all iterations)
- The parts that decide are pure and driven by a probe compiled beside the real launcher, with controls (iterations 1-2).
- The written script runs in a stand-in sessionStorage and is checked against the page's own host shape (iterations 1-2).
- The script cannot be broken out of: the host must parse to itself and be one Kosmos Plus label (iterations 1-2).
- The COM slot replaces its placeholder in place, with WebView2.h's id and signature, and the registry test checks it (iterations 1-2).
- Not seen in the app (one Kosmos Plus computer on this account) is stated, not hidden (iterations 1-2).
