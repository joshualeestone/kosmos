---
pre_challenge: true
method: challenge-loop
branch: memline-11535
diff_hash: ee9b5cc992389cff904ea1895a8a2eb9b728d8140b9344b485626f6f7accf824
validation: passed
subdir_audit: passed
timestamp: 2026-12-19T16:29:25Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes
**Total findings:** 18 (0 BLOCKERs, 7 WARNINGs, 0 CONVENTIONs, 11 NITs)
**Fixed:** 4 WARNINGs and 5 NITs | **Deferred:** 3 WARNINGs | **Asked (awaiting user):** 0

Also folded into iteration 1's commit: the design reviewer's (Mona Lisa, issuecomment-7870171283) one wording change, "open AI Settings in Kosmos on your computer", because the phone apps draw this line and their Restart has no handoff choice.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above (ITER_COMMITS was empty)
- [WARNING] docs/browser-checks/mobile-shots.js:2361 - design screen hardcoded the display name 'Ada', wrong under --data store/fresh --> FIXED (3dfc3ac89c: name read from the served card)
- [WARNING] server.memline-11535.test.js:128 - the ask and gone controls never proved their fill read at or over 85%, so their zeros could pass on the unknown-fill gate --> FIXED (3dfc3ac89c: percentOf asserts added)
- [NIT] server.memline-11535.test.js:126 - test title named a "no fill known" case it does not have --> FIXED (3dfc3ac89c)
- [NIT] server.js:26125 - settings read on every poll even with no fill --> FIXED (3dfc3ac89c: read only when a fill is known)
- [NIT] engine/chat.js:5407 - doc comment sat above the constant --> FIXED (3dfc3ac89c)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings (confirmed resolved):** 1 (the settings-read NIT)
- [WARNING] server.js:26125 - plan says "every agent" but a fill exists only where status.js reads one --> FIXED (aea9865f7a: plan and doc comment say "every agent with a readable fill"; status.js reads Claude, Codex and Gemini fills)
- [WARNING] engine/chat.js:5435 - a blocked agent at 95% gets no line --> DEFERRED: by design, recorded in the plan with its weakest premise, approved by the design reviewer
- [NIT] docs/browser-checks/mobile-shots.js:2365 - extra /api/status fetch per thread GET, failure swallowed
- [NIT] server.memline-11535.test.js:55 - assumed 1,000,000 ceiling (staging asserts the percentage, so a change fails loudly)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] server.memline-11535.test.js:126 - no route test proves the route passes its gates; the ask control's message claimed the question gate --> FIXED (8cddc09488: new route test on an idle agent at 90% that never took a turn, with its control after a turn; mutation firstLine:false in server.js goes red on it; the ask message reworded to say both gates hold there)
- [NIT] engine/chat.js:5419 - comment named the first-line row, the route passes firstLineNeverTaken --> FIXED (8cddc09488)
- [NIT] docs/browser-checks/mobile-shots.js:2353 - '**/thread*' route too wide --> FIXED (8cddc09488: '**/api/agent/*/thread*')

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs (all WARNINGs deferred after reading the code)
**Self-generated:** 0 of the above
- [WARNING] server.js:26126 - a stale fill after a restart could show the line --> DEFERRED: the line reads card.context.percent, the same number the ring and auto-save read; a restart gives the registry a new session id, so the transcript read is the new one, and a restarting agent is excluded by state. A stale fill would be a status.js defect visible on the ring too, not this change's.
- [WARNING] server.js:26126 - the older route does not get the line --> DEFERRED: the "older route" is /thread/older?before=, the scroll-up page of earlier rows. The phone apps (ChatLogic.kt, AgentInfoLogic.swift) read /thread, which carries the line. No end-of-conversation row (question, draft, account, first-line) is served on the older route, so leaving the memory line off it matches its siblings.
- [NIT] server.js:26125 - fillKnown repeats the type check (intentional, to skip the settings read)
- [NIT] engine/chat.js:5407 - one doc block for three functions
- [NIT] server.memline-11535.test.js:131 - no route-level test for the question or account gates (unreachable apart from the state gate at the route: a question shows only on a needs_you card, an account problem stops the agent); each is tested on the function
**Converged** - no new actionable findings.

#### Final validation (6j)
- [BLOCKER] final-validation: fixture-discipline.test.js "no test builds an agent card or a roster row by hand" flagged engine/chat.memline-11535.test.js:18 --> FIXED (5886f6d4c6: the unit test's stand-in card dropped its sessionName key, which memoryNearFull never reads). The guard went red on that exact line first, then green. Re-validated on the fixed HEAD.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | docs/browser-checks/mobile-shots.js:2361 | BRANCH | hardcoded display name | FIXED | 3dfc3ac89c |
| 2 | 1 | WARNING | server.memline-11535.test.js:128 | BRANCH | controls did not prove their fill | FIXED | 3dfc3ac89c |
| 3 | 2 | WARNING | server.js:26125 | BRANCH | "every agent" vs readable fill | FIXED | aea9865f7a |
| 4 | 2 | WARNING | engine/chat.js:5435 | BRANCH | blocked agents excluded | DEFERRED | by design, plan + design review |
| 5 | 3 | WARNING | server.memline-11535.test.js:126 | BRANCH | route gate wiring untested | FIXED | 8cddc09488 |
| 6 | 4 | WARNING | server.js:26126 | BRANCH | stale fill after restart | DEFERRED | same number as ring/auto-save |
| 7 | 4 | WARNING | server.js:26126 | BRANCH | older route lacks the line | DEFERRED | older is scroll-up pages; apps read /thread |
| 8 | 6j | BLOCKER | engine/chat.memline-11535.test.js:18 | BRANCH | final-validation: fixture-discipline guard | FIXED | 5886f6d4c6 |

### NITs (non-blocking, across all iterations)
- settings read only when a fill is known (iteration 1, fixed)
- doc comment placement (iterations 1 and 4)
- test title (iteration 1, fixed)
- extra /api/status fetch in the design screen (iteration 2)
- assumed 1M ceiling (iteration 2)
- firstLine comment wording (iteration 3, fixed)
- narrower shot route (iteration 3, fixed)
- fillKnown duplication (iteration 4)
- no route-level question/account test (iteration 4)

### Strengths (across all iterations)
- Same row shape as withAccountRow, derived on every read and never stored; no page or app change
- Fails closed on every doubt (unknown fill, bad threshold, other states, more urgent rows)
- Threshold from autohandoff.settingFrom, the same comparison as shouldPrompt
- Route test stages a real transcript fill and asserts the staging before trusting each zero, with positive controls
- Button names checked against web/index.html
