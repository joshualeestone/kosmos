---
pre_challenge: true
method: challenge-loop
branch: widgetfix-11785
diff_hash: aa9a5c29883b4790e46d1c82f94290b9d91de59887c1da6f3b5b955e5639ae2c
validation: passed
subdir_audit: passed
timestamp: 2026-12-23T20:30:00Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes
**Total findings:** 13 (0 BLOCKERs, 5 WARNINGs, 0 CONVENTIONs, 8 NITs)
**Fixed:** 2 | **Deferred:** 3 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above (ITER_COMMITS empty)
- [WARNING] ios/Kosmos/WidgetSnapshot.swift:140 - knownEmpty set before the delete, whose result was discarded; a failed delete (phone not unlocked since it started) was never retried --> FIXED (313a005230: SessionKeychain.remove() returns whether the item is gone; a failed delete clears knownEmpty on main)
- [WARNING] ios/LogicTests/widget/main.swift:173 - no rule for a forget after a first read that found its team kept, or after a failed save --> FIXED (313a005230: both rules added; a copy with the flag cleared only after a save fails 3 rules)
- [NIT] ios/KosmosWidget/TeamWidgetLogic.swift:25 - locked case comment named only the first-unlock case (fixed, 313a005230)
- [NIT] ios/LogicTests/widget/main.swift:174 - a no-op publish in the new setup (fixed, setup rewritten on fresh())
- [NIT] ios/LogicTests/widget/main.swift:196 - "a locked status wins over any text" tests an input read() never produces (removed)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above (line 146 is a loop line, but it is code and the finding is about callers; acted on as BRANCH)
- [WARNING] ios/Kosmos/WidgetSnapshot.swift:146 - the one-shot forgets (KosmosApp.swift:26, PushNotificationManager.swift:245) are not retried if their delete fails --> DEFERRED: the fresh-install forget is followed by a signed-out board that forgets on every read, the account switch by the new account's first write; no worse than before. Recorded in the plan.
- [NIT] WidgetSnapshot.swift:146 - a late failure hop can clear the flag after a later successful forget; safe direction
- [NIT] main.swift:129 - fresh() now publishes first; side effect contained

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/KosmosWidget/KosmosWidget.swift:151 - the locked note's words ("once this phone is unlocked") are slightly off for errSecNotAvailable on an unlocked phone --> DEFERRED: still truer than "Open Kosmos" to a signed-in person and cleared by the 5-minute retry; new copy is Josh's call, not this card. Recorded in the plan.
- [WARNING] ios/Kosmos/WidgetSnapshot.swift:146 - failure hop not tied to its forget; no test pins the interleaving --> DEFERRED: only forget() sets the flag and every save is queued by a publish() that clears it, so the hop can only cost one extra delete of an item already gone. Reasoning recorded in the plan.
- [NIT] main.swift:206 - failed-delete rule asserted only the flag (fixed, 84f1c10d6b: asserts ops and kept text)
- [NIT] main.swift:129 - fresh()'s publish ran with the previous test's saves flag (fixed, 84f1c10d6b)
- [NIT] KosmosWidget.swift:42 - read() itself is type-check covered only

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings.
- [NIT] main.swift:127 - fresh() side effect could be commented
- [NIT] SessionKeychain.swift:136 - remove() is not @discardableResult (deliberate: callers use it)
- [NIT] WidgetSnapshot.swift:141 - failure hop not tied to its forget (already recorded)

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | ios/Kosmos/WidgetSnapshot.swift:140 | BRANCH | failed delete never retried | FIXED | 313a005230 |
| 2 | 1 | WARNING | ios/LogicTests/widget/main.swift:173 | BRANCH | no rule after kept first read or failed save | FIXED | 313a005230 |
| 3 | 2 | WARNING | ios/Kosmos/WidgetSnapshot.swift:146 | BRANCH | one-shot forgets not retried | DEFERRED | followed by a repeating forget or a write; plan |
| 4 | 3 | WARNING | ios/KosmosWidget/KosmosWidget.swift:151 | BRANCH | locked note words for errSecNotAvailable | DEFERRED | copy is Josh's call; plan |
| 5 | 3 | WARNING | ios/Kosmos/WidgetSnapshot.swift:146 | BRANCH | failure hop not tied to its forget | DEFERRED | safe direction only; plan |

### NITs (non-blocking, across all iterations)
- [NIT] TeamWidgetLogic.swift:25 - locked comment (iteration 1, fixed)
- [NIT] main.swift:174 - no-op publish (iteration 1, fixed)
- [NIT] main.swift:196 - unreachable input tested (iteration 1, removed)
- [NIT] main.swift:129 - fresh() side effect (iterations 2 and 4)
- [NIT] main.swift:206 - rule asserted only the flag (iteration 3, fixed)
- [NIT] main.swift:129 - fresh() saves flag (iteration 3, fixed)
- [NIT] KosmosWidget.swift:42 - read() type-check only (iteration 3)
- [NIT] SessionKeychain.swift:136 - remove() not discardable (iteration 4)

### Strengths (across all iterations)
- The widget's read path lost nothing in the refactor; only -25291 changes, to locked (iterations 1, 2, 3, 4)
- Status numbers checked against Security's own names in the test (iterations 1, 3, 4)
- knownEmpty can only be wrong in the harmless direction (iterations 1, 2, 3, 4)
- delete() keeps the SessionStore signature; remove() is separate (iterations 2, 3, 4)
- Mutation runs: each fix removed fails its own rules (5, 2 and 3 failures)

### Checks outside the loop
- ios/LogicTests/run-widget.sh: VERDICT PASS (88 ok at 313a005230, PASS at 84f1c10d6b)
- Every logic suite compiling SessionKeychain.swift (18): PASS, run.sh 3456/3456
- xcrun --sdk iphoneos swiftc -typecheck of the widget: clean; a broken copy reports errors (control)
- pre-pr validation: PASSED (hash aa9a5c29883b); subdir audit: passed
