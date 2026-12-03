---
pre_challenge: true
method: challenge-loop
branch: navmenu-9800
diff_hash: 9758255acf39182783e6b6a299c562f847d20de3c1076cef8867dbce24d17ac9
validation: passed (focused, per Splinter 2026-11-30: guards and focused tests, no whole-suite local run; CI runs the suite)
subdir_audit: passed
timestamp: 2026-12-03T14:54:16Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 6
**Converged:** Yes (iteration 6 raised nothing new to act on)
**Total findings:** 30 (1 BLOCKER, 9 WARNINGs, 1 CONVENTION, 19 NITs; one WARNING of the 9 was a duplicate reminder)
**Fixed:** 23 | **Deferred:** 2 | **Asked (awaiting user):** 0 | **No change asked:** the rest

Validation: initial and final validation were focused, not `validation_log_run_or_skip`, per Splinter's 11-30
ruling. Focused set at the final HEAD:
- tools.mobile-shots-desktop, tools.browser-checks-wired, browser-checks-reason-grep and tools.every-test-runs: 42/42.
- Earlier on the same files: browser-checks-teardown-guard-6022, tools.browser-checks-firstrun-9519, web.nonavy-9608
  and no-name/no-brand, 63/63 in total.
- render-navmenu-anchor-9800 passes on the branch, Chromium and WebKit. Against origin/main's page it exits 1 with 32
  problems.
- The 10 existing render checks that open #burger pass.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] docs/browser-checks/mobile-shots.js:135 — desktop-flagged `narrow` size planned desktop-only screens that need 960px --> FIXED (eba6f831aa)
- [WARNING] docs/browser-checks/mobile-shots.js:160 — loosened phone-only skip planned phone states (on-screen keyboard, app header) at narrow --> FIXED (eba6f831aa, opt-in `narrowDesktop`)
- [NIT] docs/browser-checks/mobile-shots.js:67 — comments still describe the old skip rule --> FIXED (eba6f831aa)
- [NIT] docs/browser-checks/render-navmenu-anchor-9800.js:45 — fixed 150ms wait instead of a readiness signal --> FIXED (eba6f831aa)
- [NIT] docs/browser-checks/render-navmenu-anchor-9800.js:87 — OK line does not say the control ran in light only --> FIXED (eba6f831aa)
- [NIT] web/index.html:1914 — comment credits only `end`, `left: auto` also anchors --> FIXED (eba6f831aa)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 3 of the above (the comment and catch nits cite lines written in iteration 1's fix)
- [WARNING] docs/browser-checks/mobile-shots.js:164 — the new skip rules have no committed test --> FIXED (903a5ae125, plan-only tests; mutant restoring the loose rule reds 2)
- [NIT] docs/browser-checks/mobile-shots.js:4733 — the "no shot would be taken" message still lists the old rule --> FIXED (903a5ae125)
- [NIT] web/index.html:1910 — "left: auto alone would do the same" misleads --> FIXED (903a5ae125)
- [NIT] docs/browser-checks/render-navmenu-anchor-9800.js:47 — swallowed wait timeouts need a comment --> FIXED (903a5ae125)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above (the sweep regex, written in iteration 2)
- [BLOCKER] docs/browser-checks/render-navmenu-anchor-9800.js:1 — not in gated.txt, so nothing runs it and tools.browser-checks-wired.test.js is red --> FIXED (65390bcc82)
- [WARNING] docs/browser-checks/render-navmenu-anchor-9800.js:31 — Chromium only; the Mac app is a WKWebView --> FIXED (65390bcc82, ENGINES chromium+webkit; WebKit measures the same)
- [NIT] tools.mobile-shots-desktop.test.js:84 — sweep regex misses a flag on a later line --> FIXED (65390bcc82)
- [NIT] tools.mobile-shots-desktop.test.js:89 — app-header screens skip for --app-tabs, not the narrow rule --> FIXED (65390bcc82, excluded with reason)
- [NIT] docs/browser-checks/mobile-shots.js:4913 — say the phone audits do not run at narrow --> FIXED (65390bcc82)
- [NIT] docs/browser-checks/mobile-shots.js:157 — "the only phoneOnly screen" is stale --> FIXED (65390bcc82)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above (the CSS comment, rewritten in iteration 2)
- [WARNING] docs/browser-checks/render-navmenu-anchor-9800.js:52 — 4px tolerance could hide drift --> FIXED (f4b6a74e8d, header edge pinned to 1px)
- [WARNING] web/index.html:1915 — fallback claim unverified --> FIXED (f4b6a74e8d, measured: justify-self normal keeps x 391 to 496 in both engines)
- [NIT] .claude/plans/navmenu-9800.md:30 — change list numbered out of order --> FIXED (f4b6a74e8d)
- [NIT] docs/browser-checks/render-navmenu-anchor-9800.js:6 — 0.8.43 numbers not re-derivable from the file --> DEFERRED: the control reproduces the bug in the page; the reviewer called it acceptable

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 3 of the above (sweep, header-edge control and plan drift, all from iterations 2 to 4)
- [WARNING] tools.mobile-shots-desktop.test.js:93 — sweep counts any non-zero exit as skipped --> FIXED (8074bf102a, exit 2 plus message required)
- [WARNING] docs/browser-checks/render-navmenu-anchor-9800.js:103 — control never shows the header-edge rule can fail --> FIXED (8074bf102a, both rules required red by name; missing header fails)
- [CONVENTION] .claude/plans/navmenu-9800.md — plan drifted (header rule, 32 problems, weakest premise) --> FIXED (8074bf102a)
- [NIT] docs/browser-checks/mobile-shots.js:8 — usage header does not name `narrow` --> FIXED (8074bf102a)
- [NIT] docs/browser-checks/mobile-shots.js:4728 — spill cover control refused at narrow for a 1280px reason --> DEFERRED: harmless, out of scope; noted in the plan
- [NIT] docs/browser-checks/render-navmenu-anchor-9800.js:55 — swallowed waits cost 10s per failing arm --> acknowledged, no change (reviewer: acceptable for a gate check)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 actionable WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings (confirmed resolved):** 1 (the WARNING asks that the SITE_COUNTS test is green; it was run at this HEAD, 42/42 with reason-grep included)
- [NIT] render-navmenu-anchor-9800.js:61 — headless convention and swallowed waits are fine (no change asked)
- [NIT] web/index.html:1916 — the 2px button overhang, already the plan's weakest premise and covered by the check
- [NIT] docs/browser-checks/mobile-shots.js:6 — long lines, cosmetic
**Converged** — no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | mobile-shots.js:135 | BRANCH | narrow planned desktop-only screens | FIXED | eba6f831aa |
| 2 | 1 | WARNING | mobile-shots.js:160 | BRANCH | narrow planned phone states | FIXED | eba6f831aa |
| 3 | 2 | WARNING | mobile-shots.js:164 | BRANCH | skip rules untested | FIXED | 903a5ae125 |
| 4 | 3 | BLOCKER | render-navmenu-anchor-9800.js:1 | BRANCH | not in gated.txt | FIXED | 65390bcc82 |
| 5 | 3 | WARNING | render-navmenu-anchor-9800.js:31 | BRANCH | Chromium only | FIXED | 65390bcc82 |
| 6 | 4 | WARNING | render-navmenu-anchor-9800.js:52 | BRANCH | 4px tolerance | FIXED | f4b6a74e8d |
| 7 | 4 | WARNING | web/index.html:1915 | SELF | fallback claim unmeasured | FIXED | f4b6a74e8d |
| 8 | 5 | WARNING | tools.mobile-shots-desktop.test.js:93 | SELF | sweep treats any failure as skip | FIXED | 8074bf102a |
| 9 | 5 | WARNING | render-navmenu-anchor-9800.js:103 | SELF | header rule never shown to fail | FIXED | 8074bf102a |
| 10 | 5 | CONVENTION | navmenu-9800.md | SELF | plan drift | FIXED | 8074bf102a |
| 11 | 5 | NIT | mobile-shots.js:4728 | BRANCH | spill refused at narrow | DEFERRED | harmless, noted in plan |
| 12 | 4 | NIT | render-navmenu-anchor-9800.js:6 | BRANCH | 0.8.43 numbers in comment | DEFERRED | control reproduces it |

### Outstanding questions (ASKED, still unresolved when the run ended)
None.

### NITs (non-blocking, across all iterations)
- Iterations 1 to 3: comment accuracy, readiness waits, OK line wording, sweep regex, app-header exclusion, audit note, stale "only phoneOnly" line (all FIXED).
- Iteration 5: usage header (FIXED), spill refusal (DEFERRED), swallowed-wait cost (accepted).
- Iteration 6: three, no change asked.

### Strengths (across all iterations)
- The CSS fix is one rule inside the 56rem block with the cause named; nothing changes above 896px (iterations 1 to 6).
- The browser check clicks the real button, waits on the open state, runs both engines, light and dark, four widths, counts what it measured, and its in-page control must turn both edge rules red (iterations 3 to 6).
- `narrowDesktop` is a narrow opt-in, the desktop-only rule is keyed on width, and the plan-only tests pair each skip with a control (iterations 4 to 6).
- The plan carries before/after numbers, a by-hand control against main, and a named weakest premise (iterations 1, 3, 4, 6).
