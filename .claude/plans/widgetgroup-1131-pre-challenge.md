---
pre_challenge: true
method: challenge-loop
branch: widgetgroup-1131
diff_hash: 438a01f73049736d38d7baebff7ae8747056619f78aa0bb1cb3293370ce4fa21
validation: passed (Mortals, 40629 tests, 0 failed, at 27abc8ca35 on main c53462cf96)
subdir_audit: passed
timestamp: 2026-12-24T05:04:06Z
iterations: 9
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 9 (8, then 1 after rebuilding on main once #11788 merged)
**Converged:** Yes (iteration 8 raised no new BLOCKER, WARNING or CONVENTION; its two warnings were already recorded residuals)
**Total findings:** 19 actionable (0 BLOCKERs, 15 WARNINGs, 4 CONVENTIONs), plus NITs
**Fixed:** 14 | **Deferred:** 5 | **Asked (awaiting user):** 0

Final validation: the first run failed on ios.widget-wiring-11095.test.js, which pinned the launch line this branch
replaced; the pin was moved to the new call and the second run passed (584 tests, 583 pass, 0 fail, 1 skipped).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/Kosmos/WidgetSnapshot.swift:8 - header said the team is kept in the group shared with the extensions --> FIXED (dad19a035c)
- [WARNING] ios/tools/check-ipa-entitlements.sh:23 - header and want_group comment still described the old layout --> FIXED (dad19a035c)
- [WARNING] ios/Kosmos/SessionKeychain.swift:110 - the update path is reasoned, not measured, and logs nothing --> FIXED (dad19a035c): a log line on the delete, and the plan keeps the card open until a phone shows it
- [NIT] check-ipa-entitlements.sh:333 TeamProvider.kept name; SessionKeychain.swift:34 group comment; README garbled sentence; two old-layout fixtures named the wrong key (all fixed)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/tools/check-ipa-entitlements.sh:173 - the widget check refused only the shared group, not the app's own or any other --> FIXED (f38bff60ff), new alsoown case
- [WARNING] ios/Kosmos/SessionKeychain.swift:114 - with both copies present the old one was never deleted --> FIXED (f38bff60ff), save() deletes it
- [WARNING] update path unmeasured --> duplicate of iteration 1
- [NIT] KosmosWidget.swift:52 comment named the shared group (fixed); ownGroup use; wid-old coverage

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION, 3 NITs
**Self-generated:** 1 of the above (the plan residual written in iteration 1's fixes)
- [WARNING] .claude/plans/widgetgroup-1131.md:41 and SessionKeychain.swift:67 - a build naming no widget group wrote and deleted the team at once, unlike the plan --> FIXED (bd5ac07f61): former is recorded only with a usable widget group, tested
- [CONVENTION] ios/KosmosWidget/KosmosWidget.swift:52 - comment past the 120 width --> FIXED (bd5ac07f61)
- [NIT] load deleted the old copy on any read failure --> FIXED (bd5ac07f61), now only on not-found
- [NIT] formerGroup comment; the tool tests are not run by a workflow (pre-existing, not this branch)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/Kosmos/SessionKeychain.swift:114 - with the widget group filled, the old shared copy stays until the next save (up to 15 minutes) --> FIXED (c6411e32c0), a successful read deletes it too
- [CONVENTION] SessionKeychain.swift, TeamWidgetLogic.swift - added lines past 120 --> FIXED (c6411e32c0) for the lines clearly past it; the files' own lines run to 122
- [WARNING] update path unmeasured --> duplicate of iteration 1

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/Kosmos/SessionKeychain.swift:115 - the delete decision is untested --> FIXED (89fb2b510e): dropsFormer(afterReading:) with controls for a locked phone, a missing entitlement and no keychain; a mutant fails it
- [CONVENTION] SessionKeychain.swift:22, README, plan - the public repo described what earlier builds left open --> FIXED (89fb2b510e): the text states the design only
- [NIT] formerGroup used as the widget flag --> FIXED (89fb2b510e), the store keeps its place
- [NIT] the notice extension could hold the widget group --> FIXED (89fb2b510e), refused, new widgetgroup case
- [NIT] check comments said "must not hold the shared one" --> FIXED (89fb2b510e)
- [NIT] the old-copy delete never retires --> DEFERRED: one cheap call per save; a retiring flag would need its own reset after a downgrade (recorded in the plan)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] SessionKeychain.swift:118 - held() and delete() rely on group-less matching, undocumented --> FIXED (fb7ba12073), comment on baseQuery
- [WARNING] SessionKeychain.swift save() - a downgrade leaves a team in the widget group, unlisted --> FIXED (fb7ba12073), in the plan
- [WARNING] errSecMissingEntitlement is reasoned --> DEFERRED: the plan's named weakest premise; the card stays open for a device
- [NIT] group comment imprecise --> FIXED (fb7ba12073)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above (the downgrade residual written in iteration 6)
- [WARNING] SessionKeychain.swift:128 and the plan - after a downgrade, a sign-out there and an update, a signed-out person keeps the old team on the widget --> FIXED (7b05878cba): WidgetSnapshot.forgetsAtLaunch forgets at every launch with no sign-in held, tested with controls
- [NIT] the group-agreement rule uses .shared examples; no adopt refusal for an app missing the widget key (shared loop code)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 2 (update path unmeasured, iteration 1; the profile premise, iteration 6)
- [NIT] KosmosApp.swift:27 comment read as if the forget fires once --> FIXED (feb736ac0a)
- [NIT] a failed old-copy delete logs nothing
**Converged** - no new actionable findings.

#### Iteration 9 (after the rebuild on main c53462cf96)
**Reviewer model:** sonnet
**Why:** #11788 (kosmos#11785) merged first and changed the widget's keychain read. The branch's 14 commits were
applied as one patch on main; one conflict, ios/KosmosWidget/KosmosWidget.swift read(), resolved by keeping main's
TeamWidget.shown(status:text:) and reading the widget's own group (TeamWidget.widgetGroupKey). Old head f5ece15d49.
**New findings:** 0 BLOCKERs, 2 WARNINGs (both already recorded residuals), 0 CONVENTIONs, 2 NITs
- [WARNING] ios/Kosmos/SessionKeychain.swift:131 - the update path (delete the old copy, first publish refills) is untested on a device --> DEFERRED: already the plan's stated residual; the card closes only when a phone shows the widget refilling
- [WARNING] ios/Kosmos/KosmosApp.swift:27 - a signed-out launch forgets once per launch --> DEFERRED: by design per the plan, bounded, and goes through main's once-only forget()
- [NIT] ios/tools/check-ipa-entitlements.sh:149 - comment named TeamProvider.kept --> FIXED (27abc8ca35, now read())
- [NIT] ios/Kosmos/SessionKeychain.swift:47 - "the widget's only group" holds by the IPA check --> no change
**Checks on the rebuilt head:** iOS logic tests 3497/3497 (ios/LogicTests/run.sh), ios.widget-wiring-11095.test.js 6/6, test-check-ipa-entitlements.sh PASS, test-archive-config.sh PASS, full validation on Mortals 40629 tests 0 failed.
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | ios/Kosmos/WidgetSnapshot.swift:8 | BRANCH | header names the shared group | FIXED | dad19a035c |
| 2 | 1 | WARNING | ios/tools/check-ipa-entitlements.sh:23 | BRANCH | comments describe the old layout | FIXED | dad19a035c |
| 3 | 1 | WARNING | ios/Kosmos/SessionKeychain.swift:110 | BRANCH | update path unmeasured, unlogged | FIXED | dad19a035c (log); measurement stays open on the card |
| 4 | 2 | WARNING | ios/tools/check-ipa-entitlements.sh:173 | BRANCH | widget may hold other groups | FIXED | f38bff60ff |
| 5 | 2 | WARNING | ios/Kosmos/SessionKeychain.swift:114 | BRANCH | old copy kept beside a new one | FIXED | f38bff60ff |
| 6 | 3 | WARNING | .claude/plans/widgetgroup-1131.md:41 | SELF | plan and code disagree on an unnamed widget group | FIXED | bd5ac07f61 |
| 7 | 3 | CONVENTION | ios/KosmosWidget/KosmosWidget.swift:52 | BRANCH | comment width | FIXED | bd5ac07f61 |
| 8 | 4 | WARNING | ios/Kosmos/SessionKeychain.swift:114 | BRANCH | old copy lingers until the next save | FIXED | c6411e32c0 |
| 9 | 4 | CONVENTION | ios/Kosmos/SessionKeychain.swift:61 | BRANCH | lines past 120 | FIXED | c6411e32c0 |
| 10 | 5 | WARNING | ios/Kosmos/SessionKeychain.swift:115 | BRANCH | delete decision untested | FIXED | 89fb2b510e |
| 11 | 5 | CONVENTION | ios/Kosmos/SessionKeychain.swift:22 | BRANCH | public text describes earlier exposure | FIXED | 89fb2b510e |
| 12 | 5 | NIT | ios/Kosmos/SessionKeychain.swift:120 | BRANCH | old-copy delete never retires | DEFERRED | cheap; a flag needs its own downgrade reset |
| 13 | 6 | WARNING | ios/Kosmos/SessionKeychain.swift:118 | BRANCH | group-less held/delete undocumented | FIXED | fb7ba12073 |
| 14 | 6 | WARNING | ios/Kosmos/SessionKeychain.swift save() | BRANCH | downgrade residual unlisted | FIXED | fb7ba12073 |
| 15 | 6 | WARNING | ios/Kosmos/SessionKeychain.swift load() | BRANCH | missing entitlement status is reasoned | DEFERRED | the plan's weakest premise; card open for a device |
| 16 | 7 | WARNING | ios/Kosmos/SessionKeychain.swift:128 | SELF | signed-out person keeps an orphan team after a downgrade | FIXED | 7b05878cba |
| 17 | 8 | WARNING | ios/Kosmos/SessionKeychain.swift:128 | BRANCH | update path unmeasured (repeat of 3) | DEFERRED | measurement on a device closes the card |
| 18 | 8 | WARNING | ios/KosmosWidget.entitlements:7 | BRANCH | profiles allowing the group measured on build 96 only | DEFERRED | the plan's weakest premise; a refusal is loud |
| 19 | final | BLOCKER | ios.widget-wiring-11095.test.js:51 | BRANCH | final-validation: the wiring test pinned the replaced line | FIXED | pin moved to the new call |

### Outstanding questions (ASKED, still unresolved when the run ended)
- None.

### NITs (non-blocking, across all iterations)
- The tool tests (test-check-ipa-entitlements.sh, test-archive-config.sh) are run by no workflow; pre-existing (iteration 3)
- The widget group check depends on PlistBuddy's four-space array print (iterations 4, 6)
- The group-agreement rule in LogicTests uses .shared examples (iteration 7)
- No adopt-archive refusal case for an app missing KosmosWidgetKeychainGroup; the loop is shared (iteration 7)
- A failed old-copy delete logs nothing (iteration 8)

### Strengths (across all iterations)
- The default keychain group is unchanged (.shared first), and the IPA check and the adopt test pin it
- Deleting the old copy, not moving it, makes the first read write and reload the widget
- The group choice, the delete decision and the launch forget are pure functions with tests and controls
- The IPA check refuses build 96's old layout on four lines where the old check passed it
- Sign-out and fresh install clear every copy through the group-less query
