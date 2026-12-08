---
pre_challenge: true
method: challenge-loop
branch: inviterwall-9852
diff_hash: a1d6a02e9bdc677246a67077a362d31c347cc3829e21232c3cd6485f76d2560b
validation: affected suites and repo guards passed locally (201 of 201); the full suite runs in CI on the PR
subdir_audit: passed
timestamp: 2026-12-08T15:54:20Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2
**Converged:** Yes (iteration 2, a whole-branch round by a fresh reviewer: no BLOCKER; its two WARNINGs answered below)
**Total findings:** 4 WARNINGs, 4 NITs, 0 BLOCKERs
**Fixed:** 3 WARNINGs, 3 NITs | **Declined with reason:** 1 WARNING, 1 NIT | **Asked (awaiting user):** 0

#### Iteration 1 (blind, opus, the whole diff)
- [WARNING] a limit begun while a code dialog was already open could abort the request sent after the code: the round was counted at open, so the close changed nothing the limit could see. Measured by the reviewer's probe (AbortError while the remove was sent twice). FIXED: rounds count closes, and arm() reads them. render-stepupwait S4 fails on the first commit and passes now.
- [WARNING] a request sent again after a code ends at its own minute with a TimeoutError, which every caller read as "could not reach". FIXED in fedInviteMake and fedActPost: it is the timed-out case ("a code may still have been made", "check the list"). S6 fails on the first commit and passes now.
- [NIT] the limit could run two full limits after a dialog that was open at the first tick. FIXED by the same change: arm() re-reads the rounds, so the limit restarts once, from the close.
- [NIT] nothing checked that the limit still fires after a dialog. FIXED: S5 (an answer after the restarted limit shows the timed-out sentence).
- Checked and fine by the reviewer: cancel clears the timer and a late .then(arm) is inert; the dialog's promise always settles and never rejects; an unrelated dialog can only lengthen a limit; no other caller of fedInviteMake or fedActPost broke.

#### Iteration 2 (blind, sonnet, the whole branch)
- [WARNING] after a dialog the sheet's abort no longer cuts the request, because the resend carries afterStepUpCode's own minute; the comment claimed the limit "starts again in full". FIXED the comment to say exactly that. DECLINED passing the sheet's signal through to the resend: afterStepUpCode serves every caller, and one with a plain timer that already fired during the dialog would have its resend cut at once. Both limits are 60 s today, so what the person sees is unchanged.
- [WARNING] a TimeoutError while the resend's body is read is swallowed by res.json().catch, so the sheet sees a reply with no body. DECLINED: it needs the resend to answer at the 60 s mark exactly and then stall inside the body. That path existed before this branch, and it ends in the sheet's own fallback sentence, not in a false success.
- [NIT] S4 does not reach the .then(arm) branch. Noted: S1 covers that branch (removing it fails S1).
- [NIT] fedActPost's TimeoutError mapping had no check. FIXED: S7 fails on the first commit and passes now.

#### Checks run by the author
- render-stepupwait-9852.js: ALL PASS. Against origin/main's page, S1 to S4, S6 and S7 fail and the CONTROL passes. Against the first commit's page, S4, S6 and S7 fail.
- render-federation-invite-4649, render-fedinvreturn-8938, render-ownremove-4658, render-stepuphere-8728: all pass.
- node --test on the browser-check meta tests, tools.browser-checks-*, engine.reachable, web.federation-3312, web.fedinvreturn-8938, server.stepuphere-8728: 201 of 201.
- The page's inline script passes node --check.

#### After convergence: a CI red fixed
- CI suite (node linux 3/3) failed 13 unit tests in web.offline-note, native-app.macnotice-9827 and web.rename-4421: they lift the page's top-level tick() by name, and stepUpAwareLimit's inner function was also named tick and came first. Renamed limitTick. All 4519 web.* and native-app.* unit tests pass locally; render-stepupwait-9852 still ALL PASS.
