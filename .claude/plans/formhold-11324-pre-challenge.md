---
pre_challenge: true
method: challenge-loop
branch: formhold-11324
diff_hash: 3ff4dc9c40bace9675253fa4a43d5ceaf94f592d9ae4c34d6d307d7363620ce4
validation: passed
subdir_audit: passed
timestamp: 2026-12-17T20:16:08Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8 fresh, blind reviewers, then one more blind reader for the last commit only
**Converged:** No. Stopped after round 8 at Liu Kang's instruction (m10764: no ninth round; m10779: one reader for the commit past the cap; m10783: ship). Round 7 led to no change, but the final validation after it was red on the page check's own cases, and round 8 then found two real things.
**Total findings:** 29 (4 BLOCKERs, 24 WARNINGs, 1 CONVENTION, not counting repeats), plus NITs
**Fixed:** 18 | **Deferred as not an issue:** 8 | **Known, on kosmos#11424:** 3 | **Asked (awaiting user):** 0

Commits are cited by their shas after the last rebase (main 3446c4eb8d). Reviewers ran on the same commits before it.

**Run on the final code, f4c8ee42a40159088a42a3f8f02dbddc17f70776:** the page check 312 of 312 on a Mac and 312 of 312 in a Linux container (Chromium and WebKit), render-firstrun-reasons-11254.js 202 of 202, the eight related page checks, the full validation and the audit, all passing (2026-12-17 14:15 CST, on main 3446c4eb8d).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs
**Self-generated:** 0 of the above
- [WARNING] web/index.html : a failure held back was never forgotten when the board said something else on coming back --> FIXED (41aedefb9e)
- [WARNING] web/index.html : a box the person had scrolled to was still moved to once the form closed --> FIXED (41aedefb9e)
- [WARNING] web/index.html : Claude's Connect closes a form with a key half typed --> DEFERRED: the form is hidden, not emptied; a check now covers it

#### Iteration 2
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 3 WARNINGs, 0 CONVENTIONs
**Self-generated:** 0 of the above
- [BLOCKER] web/index.html : Claude's Connect left Meta's form open, so the code step just asked for was held back --> FIXED (5a96616284)
- [WARNING] web/index.html : switching from one provider to another moved the page --> FIXED (5a96616284)
- [WARNING] web/index.html : ChatGPT's form could open by itself after the press --> FIXED (5a96616284)
- [WARNING] web/index.html : Claude's own line under the box was never owed --> FIXED (5a96616284)

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs
**Self-generated:** 1 of the above
- [WARNING] docs/browser-checks/README.md:392 : the row's last sentence reads as cut off --> FIXED (b21b6ac1af, removed)
- [WARNING] web/index.html : the "form on its way" flag could stick --> DEFERRED: every read a press waits for catches its own failure
- [WARNING] web/index.html : forgetting compares two different texts --> DEFERRED: both sides are built from the same raw phase and reason

#### Iteration 4
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 3 WARNINGs, 0 CONVENTIONs
**Self-generated:** 1 of the above (code)
- [BLOCKER] web.provider-collapse.test.js : a new global broke this test --> FIXED (e17709d641)
- [WARNING] web/index.html : Meta's form, asked for before Claude's Connect, could open after it --> FIXED (e17709d641)
- [WARNING] web/index.html : a ChatGPT key refused after its form closed moved the page --> FIXED (e17709d641)
- [WARNING] web/index.html : any provider's line changing read as "this form is done" --> FIXED (e17709d641)

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION
**Self-generated:** 0 of the above
**Repeats of earlier findings:** 1 (the flag, round 3)
- [CONVENTION] .claude/plans/formhold-11324.md : the checks table named an older commit --> FIXED (37c2ed5465)
- [WARNING] web/index.html : a refused key read as done --> DEFERRED: closing the form clears its line unless the key was accepted
- [WARNING] web/index.html : a second ChatGPT download could start --> DEFERRED: the server joins the one under way

#### Iteration 6
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs
**Self-generated:** 1 of the above (code)
- [WARNING] web/index.html : a ChatGPT or Meta press after Claude's was dropped by Claude's late download question --> FIXED (7cdf4efcfc)
- [WARNING] web/index.html : a ChatGPT sign-in still starting lived on after its form closed --> FIXED (7cdf4efcfc)
- [WARNING] web/index.html : ChatGPT's Connect said "expanded" with no form open --> FIXED (7cdf4efcfc)

#### Iteration 7
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, all deferred after reading the code
**Self-generated:** not looked up (nothing was changed for them)
**Repeats of earlier findings:** 2 (the flag, round 3; the plan's table, round 5: it names its commit and points here)
- [WARNING] web/index.html:41162 : Meta's Connect that opens nothing might not release what is held --> DEFERRED: `frProviderAnswered` asks `frPayClaude` itself
- [WARNING] web/index.html:102284 : a hold with no key would be dropped --> DEFERRED: `frConnPaintUrl` is only called inside `frPaintConnect`, where the key is set
- [WARNING] web/index.html:41950 : a line owed is dropped while the cursor is in the code field --> DEFERRED: the line stands beside that field

**Final validation after it:** red twice, on cases of the page check itself, with the page right each time.
- [BLOCKER] final-validation: render-connect-linux-stuck-5449.js, five cases: it looked for something owed while the line was in view, and gave an answer a fixed 150 ms --> FIXED (a6f8fba0d2)
- [BLOCKER] final-validation: the same check, one case in two browsers: a line seen beside the form that opened is not owed --> FIXED (2a090deda0)

#### Iteration 8
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs. Both measured: this branch did them and main did not.
**Self-generated:** 0 of the above
- [WARNING] web/index.html:101808 : Claude's Connect dropped a ChatGPT sign-in under way and left its old line on screen --> FIXED (f4c8ee42a4)
- [WARNING] web/index.html:102437 : a refused Claude code can leave the code field out of view while another form is open --> KNOWN, on kosmos#11424 (Liu Kang, m10779)

#### The commit past the cap (f4c8ee42a4), one blind reader
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs
**Self-generated:** 2 of the above (both cite lines that commit wrote)
- [WARNING] web/index.html:103008 : after a ChatGPT sign-in fails and is started again, Claude's code step moves the page off it --> KNOWN, on kosmos#11424 (m10783). Measured: main does the same.
- [WARNING] web.provider-collapse.test.js:131 : the wiring is covered by the page check, by no unit test --> KNOWN, on kosmos#11424 (m10783)

### Outstanding questions (ASKED, still unresolved when the run ended)
None.

### NITs (non-blocking, across all iterations)
- [NIT] web/index.html:42035 : Gemini's or Grok's Connect does not step aside for a later press of Meta's (iteration 8, on kosmos#11424)
- [NIT] web/index.html:101940 : a refused Cancel takes the place of a code step that was owed (iteration 8, on kosmos#11424)
- [NIT] web/index.html:102442 : a comment says Claude's line goes when the step is left; it stays (iteration 8, on kosmos#11424)
- [NIT] web/index.html:103007 : Settings writes the same ChatGPT session value; whether the two can overlap was not traced (last reader)
- [NIT] web/index.html:102481 : the form's line is found from the form's id (iteration 7)

### Strengths (across all iterations)
- One place decides whether Claude's box moves the page or waits, and it reuses #11322's guard
- Every case of the page check has a control with the guard off
- A late answer is compared with the last press, so it opens, closes or moves nothing that came after it
