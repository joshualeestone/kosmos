---
pre_challenge: true
method: challenge-loop
branch: widget-11095
diff_hash: 96ddecd9f8aa7b514aafe039188486e1c86f1e5936ee6c3081bc77d452ac2ac3
validation: passed
subdir_audit: passed
timestamp: 2026-12-22T18:08:08Z
iterations: 12
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 12 (8 before a hand-resolved rebase onto main for #11662 and #11677, then 4 more on the whole branch)
**Converged:** Yes (iteration 12 found nothing new after deduplication: the stale proof is this restamp; the main-thread concern repeats iteration 10, fixed by the assertion, with BoardClient @MainActor; forget() as the one deleter is already said on lastWritten; docs/phone-notifications.md never names the shared keychain group, so it is not stale)
**Total findings:** 79 (0 BLOCKERs, 30 WARNINGs, 5 CONVENTIONs, 44 NITs)
**Fixed:** 40 | **Deferred:** 8 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 2 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] WidgetSnapshot.swift:64: "As of" showed the last change, not the last read --> FIXED (d4a11a75f: rewritten once 15 minutes old)
- [WARNING] KosmosWidget.swift:128: small widget never showed age --> FIXED (d4a11a75f: old count grey, As of line)
- [WARNING] KosmosWidget.swift:148: four medium rows overflow --> FIXED (d4a11a75f: three rows)
- [CONVENTION] SessionKeychain.swift:10: header said three items --> FIXED (d4a11a75f)
- [CONVENTION] SessionKeychain.swift:140: FreshInstall doc said two items --> FIXED (d4a11a75f)
- [NIT] privacySensitive partial; noAgents date unused; merge before profile blocks a cut

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above (the 1970 sample, a consequence of iteration 1's old-team rule)
- [WARNING] TeamWidgetLogic.swift:79: gallery sample at 1970 reads as old --> FIXED (5d2cccfbf: stamped when drawn, with a test)
- [WARNING] archive.sh:136: merging before the widget profile stops the cut --> FIXED (5d2cccfbf plan; the PR opens as a draft)
- [WARNING] KosmosWidget.swift:166: locked phone shows lines and VoiceOver text --> FIXED (5d2cccfbf: redactionReasons .privacy drops them)
- [NIT] teamShown detached showIconBadge's comment --> FIXED; noAgents date --> FIXED; backstop note; pbxproj fine

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings (confirmed resolved):** 1 (merge gate)
- [WARNING] KosmosWidget.swift:150: rely on .privacySensitive too --> FIXED (aae77bf75)
- [WARNING] TeamWidgetLogic.swift:7: keychain service and account copies untested --> FIXED (aae77bf75: run-widget checks both)
- [NIT] errSecInteractionNotAllowed read as signed out --> FIXED (aae77bf75: .locked, retried in 5 minutes)
- [NIT] archive test matched a generic refusal --> FIXED (aae77bf75)
- [NIT] memory cache --> later FIXED in iteration 5; [NIT] no "+N" --> DEFERRED: the 12-14 mock-up has none

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (.locked catching every failure, from iteration 3's fix)
**Duplicates of prior findings (confirmed resolved):** 1 (merge gate)
- [WARNING] KosmosWidget.swift:209: iOSApplicationExtension 17 form fragile --> FIXED (5594aee6e: plain iOS 17.0, typechecked both ways)
- [WARNING] KosmosWidget.swift:41: any keychain failure reads as locked --> FIXED (5594aee6e: only errSecInteractionNotAllowed)
- [WARNING] BoardClient.swift:3081: names and lines outlive a session expiry --> FIXED (5594aee6e: an hour-old team drops its lines; plan states expiry has no forget path)
- [NIT] privacySensitive inside the branch; hasTeamPrefix copy; stale read after forget (existing pattern)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings (confirmed resolved):** 1 (merge gate)
- [WARNING] KosmosWidget.swift:43: reinstall shows the last install's team before the first open --> FIXED (7103b8bb6: stated in the plan as an accepted gap; the widget cannot tell without an App Group)
- [WARNING] WidgetSnapshot.swift: keychain read on every poll --> FIXED (7103b8bb6: last written team kept in memory)
- [NIT] AsOf compared with the clock --> FIXED; FAIL text --> FIXED; header wrap --> FIXED
- [NIT] names show on a locked phone --> DEFERRED: a deliberate choice, recorded in the plan

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings (confirmed resolved):** 1 (merge gate)
- [WARNING] KosmosApp.swift:23: a fresh-install clear never reloads the widget --> FIXED (fa7340205: FreshInstall.outcome == .cleared calls forget; run()'s true also covers an existing install, so it is not reused)
- [NIT] a future kept time counts as unchanged --> FIXED (with a test)
- [NIT] lastWritten actor --> claim not added (nothing guards it); [NIT] README "both" --> FIXED

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 1 of the above (outcome placed between run()'s doc and run(), from iteration 6)
**Duplicates of prior findings (confirmed resolved):** 1 (merge gate)
- [WARNING] SessionKeychain.swift:175: outcome split run() from its doc --> FIXED (97bb59693)
- [WARNING] WidgetSnapshot.swift: save falls back to the default group --> FIXED (97bb59693: check-ipa-entitlements refuses an app whose first group is not the shared one, with a fixture)
- [NIT] widgetTeam comment named the wrong items --> FIXED; run-widget.sh claim --> deleted; timeline comment --> FIXED
- [NIT] actor annotation; "+N" --> DEFERRED (as iteration 3)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings (confirmed resolved):** 2 (merge gate; session expiry, iteration 4)
- [WARNING] BoardClient.swift:3081: a partial read could publish no agents --> DEFERRED: the hook runs only on a 2xx whose list parsed (Board.parseAgents), the same list the Agents tab shows
- [NIT] constant copies (guarded); iOS 16 padding not seen on a device; no privacy manifest (consistent with KosmosNotice)
**Converged**: no new actionable findings at iteration 8.

#### Rebase (after iteration 8)
Rebased by hand onto origin/main for kosmos#11662 (NewPhone, SessionKeychain.phoneMark) and kosmos#11677 (archive SDK check). SessionKeychain keeps both new items, phoneMark outside FreshInstall's list as main intends. Main's 27.0-SDK --from-archive case gained the widget's profile and build number (169d664681), without which it stopped before the SDK check.

#### Iteration 9
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/tools/test-archive-config.sh:196: no case shows adopt-archive refusing a bad widget --> FIXED (228b1bc9b3: four refusals; each fails with the widget out of the check loop, control run and restored)
- [NIT] asc-open.js "all four lines" is now six --> FIXED (228b1bc9b3: every line that sets it)
- [NIT] plan: expiry "no forget path" overstated --> FIXED (228b1bc9b3)
- [NIT] account-change gap before onChange; run-widget reader path; AnyView --> noted, end state correct

#### Iteration 10
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] archive.sh:140 / plan: merge condition in prose only --> FIXED (d7c364cc36: recorded done 12-21 23:55, checked 12-22 in both profile folders)
- [WARNING] KosmosWidget.swift:56: a non-locked keychain error reads as signed out --> DEFERRED: accepted for v1 in the plan; the store build cannot reach it (first-group check)
- [WARNING] WidgetSnapshot.swift:76: lastWritten unguarded --> FIXED (d7c364cc36: publish and forget assert the main thread; callers are BoardClient @MainActor and take)
- [NIT] forget after clear only reloads; dev-build fallback group --> noted

#### Iteration 11
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION, 4 NITs
**Self-generated:** 1 of the above (the plan's rewrite wording)
- [WARNING] KosmosApp.swift:27, BoardClient.swift:982, 3081: the widget's wiring is untested --> FIXED (d59f456a06: ios.widget-wiring-11095.test.js pins all three, each with its line-removed control)
- [CONVENTION] check-ipa-entitlements.sh:89: #6487 comment detached from its code --> FIXED (d59f456a06)
- [NIT] #9471 header "both" --> FIXED; plan 15-minute rewrite --> FIXED; take() not @MainActor --> as iteration 10

#### Iteration 12
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings (confirmed resolved):** 2 (main thread, iteration 10; the proof's own staleness, restamped now)
- [WARNING] WidgetSnapshot.swift:104: another deleter would desync lastWritten --> DEFERRED: the lastWritten comment already names forget() as the one place it is deleted
- [CONVENTION] docs/phone-notifications.md: shared group not documented --> DEFERRED: the doc never names the group (searched), so nothing in it is stale
- [NIT] medium widget's grey count wording; notice's hasTeamPrefix copy covered by run.sh
**Converged**: no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | ios/Kosmos/WidgetSnapshot.swift:64 | BRANCH | As of is last change | FIXED | d4a11a75f |
| 2 | 1 | WARNING | ios/KosmosWidget/KosmosWidget.swift:128 | BRANCH | small widget shows no age | FIXED | d4a11a75f |
| 3 | 1 | WARNING | ios/KosmosWidget/KosmosWidget.swift:148 | BRANCH | medium overflows | FIXED | d4a11a75f |
| 4 | 1 | CONVENTION | ios/Kosmos/SessionKeychain.swift:10 | BRANCH | item count | FIXED | d4a11a75f |
| 5 | 1 | CONVENTION | ios/Kosmos/SessionKeychain.swift:140 | BRANCH | FreshInstall doc | FIXED | d4a11a75f |
| 6 | 2 | WARNING | ios/KosmosWidget/TeamWidgetLogic.swift:79 | SELF | sample at 1970 | FIXED | 5d2cccfbf |
| 7 | 2 | WARNING | ios/tools/archive.sh:136 | BRANCH | merge before profile | FIXED | plan + draft PR |
| 8 | 2 | WARNING | ios/KosmosWidget/KosmosWidget.swift:166 | BRANCH | locked phone lines | FIXED | 5d2cccfbf |
| 9 | 3 | WARNING | ios/KosmosWidget/KosmosWidget.swift:150 | SELF | privacySensitive | FIXED | aae77bf75 |
| 10 | 3 | WARNING | ios/KosmosWidget/TeamWidgetLogic.swift:7 | BRANCH | keychain names untested | FIXED | aae77bf75 |
| 11 | 4 | WARNING | ios/KosmosWidget/KosmosWidget.swift:209 | BRANCH | availability form | FIXED | 5594aee6e |
| 12 | 4 | WARNING | ios/KosmosWidget/KosmosWidget.swift:41 | SELF | any failure is locked | FIXED | 5594aee6e |
| 13 | 4 | WARNING | ios/Kosmos/BoardClient.swift:3081 | BRANCH | lines outlive expiry | FIXED | 5594aee6e |
| 14 | 5 | WARNING | ios/KosmosWidget/KosmosWidget.swift:43 | BRANCH | reinstall window | FIXED | 7103b8bb6 (plan) |
| 15 | 5 | WARNING | ios/Kosmos/WidgetSnapshot.swift | BRANCH | keychain read per poll | FIXED | 7103b8bb6 |
| 16 | 6 | WARNING | ios/Kosmos/KosmosApp.swift:23 | BRANCH | fresh install no reload | FIXED | fa7340205 |
| 17 | 7 | WARNING | ios/Kosmos/SessionKeychain.swift:175 | SELF | doc split from run() | FIXED | 97bb59693 |
| 18 | 7 | WARNING | ios/Kosmos/WidgetSnapshot.swift | BRANCH | default-group fallback | FIXED | 97bb59693 |
| 19 | 3 | NIT | ios/KosmosWidget/KosmosWidget.swift:166 | BRANCH | no +N | DEFERRED | not in the 12-14 mock-up |
| 20 | 5 | NIT | ios/KosmosWidget/KosmosWidget.swift:181 | BRANCH | names on lock screen | DEFERRED | deliberate, in the plan |
| 21 | 8 | WARNING | ios/Kosmos/BoardClient.swift:3081 | BRANCH | partial read | DEFERRED | only a parsed 2xx list reaches it |
| 22 | 9 | WARNING | ios/tools/test-archive-config.sh:196 | BRANCH | widget refusals untested | FIXED | 228b1bc9b3 |
| 23 | 10 | WARNING | .claude/plans/widget-11095.md | BRANCH | merge condition in prose | FIXED | d7c364cc36 |
| 24 | 10 | WARNING | ios/KosmosWidget/KosmosWidget.swift:56 | BRANCH | error reads as signed out | DEFERRED | accepted for v1, store build checked |
| 25 | 10 | WARNING | ios/Kosmos/WidgetSnapshot.swift:76 | BRANCH | lastWritten unguarded | FIXED | d7c364cc36 |
| 26 | 11 | WARNING | ios/Kosmos/KosmosApp.swift:27 | BRANCH | wiring untested | FIXED | d59f456a06 |
| 27 | 11 | CONVENTION | ios/tools/check-ipa-entitlements.sh:89 | BRANCH | comment detached | FIXED | d59f456a06 |
| 28 | 12 | WARNING | ios/Kosmos/WidgetSnapshot.swift:104 | BRANCH | another deleter | DEFERRED | forget() named as the one deleter |
| 29 | 12 | CONVENTION | docs/phone-notifications.md | BRANCH | group undocumented | DEFERRED | the doc never names it |

### NITs (non-blocking, across all iterations)
- noAgents carried an unused date (1, 2) --> fixed
- privacySensitive inside the redaction branch is belt and braces (4)
- hasTeamPrefix is a third copy of usableGroup, guarded for the listed cases (4)
- a stale in-flight read after forget follows the icon badge's existing pattern (4)
- AsOf compared with the clock (5) --> fixed; version FAIL text (5) --> fixed; header wrap (5) --> fixed
- a future kept time (6) --> fixed; README both (6) --> fixed
- widgetTeam comment, run-widget claim, timeline comment (7) --> fixed
- iOS 16 padding fallback to see on a device; no widget privacy manifest, as KosmosNotice (8)

### Strengths (across all iterations)
- The writer and reader compile and run together in run-widget.sh, with controls, so a form drift fails in CI (1-8)
- Every forget path is covered: board forget with clearIcon, Sign out, fresh install (1-8)
- The signing pipeline is extended at every step, each new refusal with its own fixture (1-8)
- The pbxproj additions are complete and consistent (1-8)
