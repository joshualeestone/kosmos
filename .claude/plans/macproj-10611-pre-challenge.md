---
pre_challenge: true
method: challenge-loop
branch: macproj-10611
diff_hash: 386954853dca62aadf16685363988176f5340cfb195dd5059850cbea77ff8f49
validation: passed
subdir_audit: passed
timestamp: 2026-12-09T21:53:20Z
iterations: 11
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 11
**Converged:** Yes (iteration 11 raised no new BLOCKER, WARNING or CONVENTION)
**Total actionable findings:** about 30 across iterations 1 to 10 (no BLOCKERs; WARNINGs and CONVENTIONs), plus NITs
**Fixed:** all but the deferrals listed below | **Deferred:** 6 | **Asked (awaiting user):** 0

Reviewer models alternated: odd iterations Opus 5.5, even iterations Sonnet 5.5.
Self-generated: iterations 7 and 8 each acted on one SELF finding (iteration 7 found round 1's sound premise wrong in the
plan wording and the code comment; iteration 8 found that round 7's own "either layout" change missed side-by-side takeovers).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
- [WARNING] web/index.html macNoticeListRings: needs-you and ready never rang --> FIXED (16c29cf46f)
- [WARNING] web/index.html macNoticeNew: needs and ready shared one target, ready replaced needs --> FIXED (16c29cf46f)
- [WARNING] web/index.html macNoticeAgentOf: file-key sessions did not match --> FIXED (16c29cf46f)
- [WARNING] web/index.html: a target could pass the app's 200 limit --> FIXED (190 cap, 16c29cf46f)
- [CONVENTION] comments and muted-project test --> FIXED (16c29cf46f, 45bdfa7ce6)

#### Iteration 2
**Reviewer model:** sonnet
- [WARNING] macNoticeTargetOnScreen ignored PJ_VIEW --> FIXED (68912526f9)
- [WARNING] needs-you vs a direct-message unread overlap --> DEFERRED: a self-report is not a DM, both show by design
- [WARNING] Sec-Fetch-Site can be hand-sent by a local agent --> DEFERRED: names and ids only, same posture as /api/mac-notice/shown

#### Iteration 3
**Reviewer model:** opus
- [CONVENTION] native-app/main.swift comment; plan wording --> FIXED (a72df0cc06)
- [WARNING] a posted row with no project produced a dead target --> FIXED (a72df0cc06)
- [WARNING] agent-token arm and release path untested --> FIXED (a72df0cc06)

#### Iteration 4
**Reviewer model:** sonnet
- [WARNING] a duplicate id in one list posted twice --> FIXED (3b6b80adc2)
- [WARNING] a click on a project the page did not know yet was dropped --> FIXED (one extra read, 3b6b80adc2)

#### Iteration 5
**Reviewer model:** opus
- [WARNING] Settings copy did not name the new notices --> FIXED (6bb3448a89)
- [WARNING] the retry ran before its own extra read landed --> FIXED (6bb3448a89)
- [CONVENTION] Swift comments --> FIXED (6bb3448a89)

#### Iteration 6
**Reviewer model:** sonnet
- [WARNING] copy did not say the new notices need the phone's notifications on --> FIXED (7b620705b1)
- [WARNING] levelProjectId pushes listed with no project --> FIXED (7b620705b1)

#### Iteration 7
**Reviewer model:** opus
- [WARNING] a post rang nowhere while the projects panel or window was hidden --> FIXED (da458303f3)
- [WARNING] a room open beside the agents (side-by-side layout) counted as off screen --> FIXED (da458303f3)
- [WARNING] Settings promised "each rings once" --> FIXED (copy changed, da458303f3)
- [NIT] second click during the extra read; 190 cut on the board --> FIXED (da458303f3)

#### Iteration 8
**Reviewer model:** sonnet
- [WARNING] a side-by-side takeover over the room still counted as on screen --> FIXED (bdb9f63630)
- [WARNING] the post sound ignored the poll's adding and confirming pauses --> FIXED (bdb9f63630)
- [WARNING] a re-asked click before the projects load restarted its 60 s hold --> FIXED (bdb9f63630)
- browser-check surface trailers --> FIXED (f76d667885, empty commit)

#### Iteration 9
**Reviewer model:** opus
- [CONVENTION] plan said "each guard perturbed" without naming them --> FIXED (6d07e0bfc7; seven perturbations re-measured, all red)
- [NIT] a delayed second pop; a failed first read leaves a held click to expire --> recorded in the plan

#### Iteration 10
**Reviewer model:** sonnet
- [WARNING] a project's sound switch did not silence its needs-you and ready --> FIXED (255c97b0a3)
- [NIT] nested ternary; plan item 2 open question --> FIXED (255c97b0a3)
- [WARNING] a push older than 10 minutes when the page next reads is lost --> DEFERRED: stale by then, the phone had it
- [WARNING] a repeated id after expiry is silent --> DEFERRED: no sender reuses an id within 10 minutes
- [WARNING] Sec-Fetch-Site forgeable --> DEFERRED (duplicate of iteration 2)

#### Iteration 11
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 6 NITs
**Converged.**

### Deferred (with reasoning)
- needs-you vs DM overlap: a self-report is not a direct message; both are shown by design.
- Sec-Fetch-Site forgeable by a local agent: the list is names and ids, never words; same posture as the existing shown route.
- 10-minute expiry while the Mac sleeps: the push is stale by the time it would show.
- Repeated id after expiry: no sender reuses an id inside the window.
- First-poll gap (a push before the app has said its notice state): accepted and stated in the plan.
- UTF-16 slicing of a 190-character part: ids are short ASCII in practice.

### NITs (non-blocking)
- [NIT] web/index.html kosmosOpenFromNotice docblock still describes only the agent case (iteration 11)
- [NIT] web/index.html unknown-project reread restarts the 60 s hold (iteration 11)
- [NIT] web/index.html ringNewMessages can be silent on its first read after the panel shows (iteration 11)
- [NIT] native-app/main.swift:2697 "decides the same way" wording (iteration 11)
- [NIT] plan: "both cut ids at 190" (the board cuts id at 200, session and project at 190) (iteration 11)
- [NIT] prefixed targets still POST /api/mac-notice/shown, a harmless wasted request (iterations 7, 11)

### Strengths
- Prefixed targets keep project, needs-you and ready notices out of the direct-message identifier and shown key space.
- The board list is recorded only after every phone gate and the cooldown, holds names and ids only, 50 entries, 10 minutes.
- The list reaches only the page's own same-origin poll with no agent token; the server test pins every refused arm.
- Page tests lift the real functions, with controls; seven guards were broken by hand and each went red.
