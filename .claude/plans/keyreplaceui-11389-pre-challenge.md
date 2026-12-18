---
pre_challenge: true
method: challenge-loop
branch: keyreplaceui-11389
diff_hash: 5c53a2894c98ef773d0baef3d405bfaa60c6b7ac70002367dfb5b3a17bdded87
validation: failed (helper unavailable on this box: no npm/yarn on PATH for the repo's type-check/lint-fix/test/build sequence; validated instead with the runtime node, the no-schtasks preload and the CI token-off switch: every web*.test.js, browser-checks-*.test.js and tools.browser-checks-*.test.js file plus the signed-out, key-route, account and policy suites, 4855 run, whose one red from this diff (#6022, the abort without its own .catch) was fixed in the head commit 7860feaa0b and its four suites (teardown-guard-6022, reason-grep, wired, indexed) rerun 21/21 there (the other reds, 6 browser-checks-pr-select replay tests and 3 tools.browser-checks-skills-3801 tests, fail identically on unchanged origin/main in a clean worktree); the browser check docs/browser-checks/render-account-replacekey-11389.js ALL PASS through the box's Chromium stand-in, and FAILS under each of 9 deliberate mutations of the code it guards; both browser-check gates (kosmos_browser_check_gate, kosmos_browser_check_surface_gate) exit 0)
subdir_audit: passed
timestamp: 2026-12-18T09:01:34Z
iterations: 7
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 7
**Converged:** Yes. Iteration 7 returned 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs (5 NITs, recorded below and not acted on). No code changed after iteration 7's review.
**Total findings:** 23 (1 BLOCKER, 17 WARNINGs, 5 CONVENTIONs, 43 NITs)
**Fixed:** 23 | **Deferred:** 0 | **Asked (awaiting user):** 0
Each round's findings, fixes and the NITs not taken (with reasons) are in .claude/plans/keyreplaceui-11389.md, one section per round.

The branch was first built on slice 2a (keyreplace-11389) and rebased onto origin/main once #11462 merged (c268e368ef); commit subjects and the six Browser-check-surface trailers were compared before and after. The head commit repeats the trailers so a squash keeps them.

### Per-Iteration Breakdown

#### Iteration 1
**New findings:** 0 BLOCKERs, 6 WARNINGs, 1 CONVENTION, 6 NITs
- [WARNING] web/index.html acctWireLapsedRows: route refusals shown raw (lowercase, no stop) --> FIXED (acctReplaceSentence over asSentence)
- [WARNING] web/index.html: a refusal after the row was repainted was dropped --> FIXED (said on the list's status line)
- [WARNING] web/index.html: focus lost and the status line off-screen after a save --> FIXED (scroll to the line, focus the list)
- [WARNING] web/index.html: a lapsed Grok row claimed "API key account" though it may have been a sign-in --> FIXED ("Grok account", "Sign-in or key missing", "Add a new key")
- [WARNING] web/index.html acctListBusy: an open empty panel held the list still --> FIXED (only a typed key or a save in flight)
- [WARNING] docs/browser-checks/render-account-replacekey-11389.js: assertions that could not fail --> FIXED (real refusal shapes, a Gemini row, the detached field, a follow-up read; mutations proved)
- [CONVENTION] web/index.html: a #set-accounts-msg writer did not cancel the pending write --> FIXED (acctCancelSay first)

#### Iteration 2
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 6 NITs
- [WARNING] web/index.html: unlisted-badge rows that can take a key hid their reason in a title --> FIXED (visible line; "Shared key in use")
- [WARNING] web/index.html: an open empty panel closed under a background read, focus lost --> FIXED (ACCT_REPLACE_OPEN, folder-keyed data attributes)
- [WARNING] web/index.html: the board's sentence taken apart with regexes --> FIXED (engine sends connection.reason)
- [WARNING] docs/browser-checks/render-account-replacekey-11389.js: hand-written fixture rows --> FIXED (rows built by signedOutRows)

#### Iteration 3
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 8 NITs
- [WARNING] engine/signedoutaccounts.js + web/index.html: a folder that is gone offered a button the route always refuses --> FIXED (folderGone, no button, "needs adding again")
- [WARNING] docs/browser-checks/render-account-replacekey-11389.js: no assertion the panel closes or the row leaves after a save --> FIXED (both asserted; mutation proved)

#### Iteration 4
**New findings:** 0 BLOCKERs, 2 WARNINGs, 3 CONVENTIONs, 5 NITs
- [CONVENTION] docs/browser-checks/README.md: the new check not listed (browser-checks-indexed red) --> FIXED
- [CONVENTION] browser-checks-reason-grep.test.js: no SITE_COUNTS line --> FIXED
- [CONVENTION] docs/browser-checks/render-account-replacekey-11389.js: route handler outside a try (#6022) --> FIXED
- [WARNING] web/index.html listSay: focus pulled from wherever the person had gone --> FIXED (only from the page or the list; tested)
- [WARNING] web/index.html: a superseded read pruned the open-panel memory --> FIXED (acctReplacePrune by the painting read only)

#### Iteration 5
**New findings:** 1 BLOCKER, 1 WARNING, 0 CONVENTIONs, 7 NITs
- [BLOCKER] docs/browser-checks/gated.txt: the check was never run by the runner (tools.browser-checks-wired red) --> FIXED
- [WARNING] engine/signedoutaccounts.js: folderGone only looked up for signed-out rows; a gone folder behind a shared key kept a button --> FIXED (every readable row; engine test with control; mutation proved)

#### Iteration 6
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 6 NITs
- [WARNING] web/index.html: the toggle closed the panel while a save was out, hiding its answer --> FIXED (locked during a save; tested; mutation proved)
- [WARNING] web/index.html: a transport failure showed the browser's text and "nothing was changed" --> FIXED ("We could not tell whether the key was saved"; tested; mutation proved)
- [CONVENTION] commits: Browser-check-surface trailers only on early commits (a squash could lose them) --> FIXED (repeated on the head commit)

#### Iteration 7
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 5 NITs
**Converged** -- no new actionable findings.
- [NIT] engine/signedoutaccounts.js: folderGone does not change the reason of a default-unsure or shared-key-unsure row (needs a second fault) --> not acted on (converged; follow-up on #11389)
- [NIT] "Needs adding again" does not say how (adding a Grok account with the same label brings it back) --> not acted on (follow-up on #11389)
- [NIT] a person-started repaint during a save draws the row with Save enabled (the route's 409 limits it) --> not acted on (follow-up on #11389)
- [NIT] a superseding repaint can clear "the new key is saved" line --> not acted on (accepted in round 2)
- [NIT] the server's own signedOutRows call is not exercised end to end for reason/folderGone; Chromium only --> not acted on (follow-up on #11389)

### Outstanding questions (ASKED)
None.
