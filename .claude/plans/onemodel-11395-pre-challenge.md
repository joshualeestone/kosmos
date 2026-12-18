---
pre_challenge: true
method: challenge-loop
branch: onemodel-11395
diff_hash: 6c94d921ae0b9a77ea70bc9a45338e6b8feda4515d4b4bf90c3a37e80fea49e8
validation: passed
subdir_audit: passed
timestamp: 2026-12-18T00:52:56Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5
**Converged:** Yes
**Total findings:** 20 (2 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 14 NITs)
**Fixed:** 5 | **Deferred:** 1 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER (from the validation run alongside it), 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [BLOCKER] initial-validation: test-support.tmpscope-first-9104.test.js failed (web.onemodel-11395.test.js never required test-support/tmpscope) --> FIXED (fb4b877fab)
- [NIT] web.qwen-agent-5977.test.js:91 - no paint of a Qwen agent with no model name
- [NIT] web.onemodel-11395.test.js:47 - the three hide sites are pinned by source text; only the model-block hide runs end to end
- [NIT] web/index.html:68785 - the hidden path leaves #d-model-why's text

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html:68778 - the #5491 comment above modelStep read as saying only a never-recorded agent loses the restart line --> DEFERRED: main's comment (Origin BRANCH); it makes no "only" claim and both of its statements are still true; the #11395 comment directly below states the wider rule. Iterations 3 and 5 did not raise it.
- [NIT] .claude/plans/onemodel-11395.md:20 - "rebased after it merges" is past tense now (fixed in 2e68220643 with the plan update)
- [NIT] web/index.html:68790 - #d-model-why and the connect button are left (same as the never-recorded hide)
- [NIT] engine/modelname-4416.test.js:158 - a two-line note where the removed test was

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 1 NIT
**Self-generated:** 0 of the above
- [NIT] web/index.html:70017 - the #5091 comment's "Gemini picks its own model" example no longer occurs on the agent page
Converged on the product change. The design-shot screens for Mona were then added (76a1533627, 8667984ba8, f946667b0b), which reopened the loop on the new code.

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 1 BLOCKER, 2 WARNINGs, 1 CONVENTION, 2 NITs
**Self-generated:** 0 of the above (the screens are new branch code, not a loop fix)
- [BLOCKER] docs/browser-checks/mobile-shots.js:2232 - the three new screens stub /api/status without `noServiceWorker: true`; tools.mobile-shots-serviceworker-6206.test.js fails on them --> FIXED (2e68220643). Control: with the flag removed from one screen the guard fails 3 of 3 and names it; restored, 3 of 3 pass.
- [WARNING] docs/browser-checks/mobile-shots.js:926 - the Claude screen's wait (block not hidden) is already true before the repaint --> FIXED (2e68220643): every screen first waits for #d-runson to name the stubbed model
- [WARNING] docs/browser-checks/mobile-shots.js:2235 - raw model ids in the stub (Runs on would read them) --> FIXED (2e68220643): Claude Opus 5.5, Gemini 3 Pro, DeepSeek V3.2
- [CONVENTION] .claude/plans/onemodel-11395.md - the plan names no screens --> FIXED (2e68220643)
- [NIT] mobile-shots.js - no `after` for the route (each screen gets a new page; the comment now says so)
- [NIT] mobile-shots.js:903 - say that neverRecorded = false is what makes the shots about #11395 (the comment now says so)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [NIT] mobile-shots.js:904 - "the sample agent is not recorded" holds for --data sample only
- [NIT] web/index.html:68787 - the hidden path leaves the previous agent's options in the hidden menu (unreachable: step hidden, Switch disabled)
- [NIT] render-muse-signin-3939.js:726 - its comment says "no Claude model list" where the assertion checks the block is hidden
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | web.onemodel-11395.test.js:1 | BRANCH | new test file did not require tmpscope first | FIXED | fb4b877fab |
| 2 | 2 | WARNING | web/index.html:68778 | BRANCH | #5491 comment read as an exclusive claim | DEFERRED | main's comment, no exclusive claim; rule stated just below |
| 3 | 4 | BLOCKER | docs/browser-checks/mobile-shots.js:2232 | BRANCH | screens stub a route without noServiceWorker | FIXED | 2e68220643 |
| 4 | 4 | WARNING | docs/browser-checks/mobile-shots.js:926 | BRANCH | Claude screen's wait could pass before the repaint | FIXED | 2e68220643 |
| 5 | 4 | WARNING | docs/browser-checks/mobile-shots.js:2235 | BRANCH | raw model ids in the stub | FIXED | 2e68220643 |
| 6 | 4 | CONVENTION | .claude/plans/onemodel-11395.md | BRANCH | plan names no screens | FIXED | 2e68220643 |

### Evidence beyond review

- Tests naming the changed code 46 of 46; browser checks render-bedrock-agent-9760, render-made-before, render-muse-signin-3939, render-firstrun-grok-3386, render-provider-order-3651, render-glm-add-7206, render-unread-edge-3743 (72) and render-agentdm-3414 (40) pass after the rebase.
- tools.mobile-shots-serviceworker-6206.test.js 3 of 3, with the perturbation control above.
- Design shots: 12 (3 screens, desktop and iPhone 15, light and dark), 0 errors, 0 overflow, each looked at: Claude keeps its model menu and restart line; Gemini and DeepSeek show only Runs on.
- Full validation PASSED at 2e68220643 (hash 6c94d921ae0b); subdir audit 0.

### NITs (non-blocking, across all iterations)
- iteration 1: Qwen-without-model-name paint; hide sites pinned by source; #d-model-why left under a hidden step
- iteration 2: plan tense (fixed); the same #d-model-why note; a note where a removed test was
- iteration 3: a stale "Gemini picks its own model" example in an older comment
- iteration 4: route needs no after (comment added); say why neverRecorded = false matters (comment added)
- iteration 5: sample-data wording; previous options left in the hidden menu; a Muse check comment's wording

### Strengths (across all iterations)
- oneModelAgent is exactly the old one-option branch's condition, used by all three hide sites (iterations 1 to 5)
- modelStep.hidden is set on every paint, so the block returns for the next Claude or OpenAI agent; OPENAI_DETAIL_GEN still guards a late fetch (iterations 1 to 5)
- nothing removed is still referenced anywhere in the repo (iterations 1 to 5)
- each design-shot wait can fail in the direction that matters, and the stub sets exactly the fields the page reads (iteration 5)
