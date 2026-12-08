---
pre_challenge: true
method: challenge-loop
branch: msgname-10423
diff_hash: 4510845361aae12ec02b433cbc2d012f45de8a447e6054f8d3e991e47d9c3224
validation: passed
subdir_audit: passed
timestamp: 2026-12-08T00:01:02Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped at the fleet's 8-round cap (Splinter's ruling for Josh, 2026-10-22: past 8 rounds continue only while a BLOCKER is open). No BLOCKER was open after round 8; its two WARNINGs were fixed (b31dea9fcb) and are not re-reviewed.
**Fixed:** every WARNING and CONVENTION from rounds 1 to 8 | **Deferred:** the outbox drain and the #8658 starting-agent wait (plan file, "Not done") | **Asked:** 0

Round-by-round detail is in the commit subjects (one commit per round, `kosmos#10423 review N: ...`); the summary below is from them and from the reviews.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**Self-generated:** 0
- [WARNING] engine/messages.js displayNameTarget: sessionName-first and ours-only not pinned by tests --> FIXED (738b30476f)
- [NIT] hint lists only three names; a fourth was untested --> FIXED (738b30476f)
- [CONVENTION] plan did not state the trust model --> FIXED (738b30476f)

#### Iteration 2
**Reviewer model:** sonnet
**Self-generated:** 0
- [WARNING] engine/messages.js: why toName is rewritten before the self-send guard, and why a starting agent is not waited for, unstated --> FIXED (2df2baeb48)

#### Iteration 3
**Reviewer model:** opus
**Self-generated:** 0
- [BLOCKER] engine/messages.js displayNameTarget: while an agent restarts (no card), its handle typed as a display name reached a look-alike agent shown under that name --> FIXED (953d291f7a), guard on other agents' handles
- [WARNING] the hint was written into the message record --> FIXED (953d291f7a)
- [WARNING] the hint could name the sender --> FIXED (953d291f7a)

#### Iteration 4
**Reviewer model:** sonnet
**Self-generated:** 1 (the iteration 3 guard covered handles only)
- [BLOCKER] engine/messages.js: a stopped agent's shown name did not block the match --> FIXED (eb995bbba7)
- [WARNING] an unreadable agent list routed by display name --> FIXED (eb995bbba7), fails closed

#### Iteration 5
**Reviewer model:** opus
**Self-generated:** 0
- [WARNING] no end-to-end test through the wired agent list --> FIXED (cc7016aa5d)
- [WARNING] a guarded refusal did not say why --> FIXED (cc7016aa5d)
- [CONVENTION] outbox gap unrecorded --> FIXED (cc7016aa5d), plan "Not done"

#### Iteration 6
**Reviewer model:** sonnet
**Self-generated:** 0
- [NIT] two requires of agentnames in displayNameTarget --> FIXED (1190215c56)
- Tree guard (fixture-discipline) then found hand-built cards in the new tests --> FIXED (52cc24d01d), rebuilt from test-support/fleet

#### Iteration 7
**Reviewer model:** opus
**Self-generated:** 1 (iteration 3's hint wording)
- [WARNING] engine/messages.js: typing a restarting agent's exact handle was told "use the one you mean by its handle" --> FIXED (eaac2bf1bd)
- [NIT] unused `let handles` --> FIXED (eaac2bf1bd)
- [NIT] outbox gap deserves a follow-up --> DEFERRED: recorded in the plan and the PR

#### Iteration 8
**Reviewer model:** sonnet
**Self-generated:** 1 (iteration 7's wording)
- [WARNING] "is not running right now" is untrue for a starting agent --> FIXED (b31dea9fcb), "has no session open on this computer right now"
- [NIT] a comment still said `to` is logged as typed --> FIXED (b31dea9fcb)
- [NIT] review-round citations in code comments --> FIXED (b31dea9fcb)
- [WARNING] outbox drain differs from a live send --> DEFERRED: documented limitation, the sender is told

#### Final validation (6j)
- First run red: one-derivation.test.js #4183, a hand copy of the "card is ours" check at engine/messages.js:2128 --> FIXED (a42644a064), projects.ourCard, the idiom the file already uses twice
- Second run: PASSED, 2064 tests, 0 failed, head a42644a064

### NITs (non-blocking)
- engine/messages.js: the single-match hint gives a command form and the several-match hint does not (iteration 7)
- engine/messages.js: NO_SUCH_AGENT could be a constant exported from chat.js (iteration 8)

### Strengths (across all iterations)
- The display-name rewrite happens once, before the self-send guard, valves, queue and record, so every later use keys on the sessionName (iterations 7, 8)
- A display name routes only when no other agent's handle or shown name matches it, and fails closed on an unreadable list, with controls that flip each outcome (iterations 5, 7, 8)
- The hint goes only to the sender, never into the record, never names the sender or an agent not ours (iterations 3, 7, 8)
