---
pre_challenge: true
method: challenge-loop
branch: widget-11095
diff_hash: 812b6b3c4a5c5d0043daa2d169f80cf1e8983fd995a44458e3196101ba471bcf
validation: passed
subdir_audit: passed
timestamp: 2026-12-23T04:42:56Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

Re-run after 26c4b3e439 (the widget's keychain write and reload leave the main thread), on top of the 12-iteration
converged review of 2194431353.

**Iterations:** 8
**Converged:** No. Stopped at the 8-round cap (Splinter's usage rule of 2026-10-22 11:08, Josh told: "Cap
challenge/review loops at 8 rounds. Past 8, continue ONLY while a BLOCKER is open; warnings and nits go on a follow-up
card and the PR ships"). No BLOCKER was open. Round 8 raised one new WARNING, carried to card #11095 (comment
7979604218) with two re-raised deferred ones.
**Total findings:** 30 (0 BLOCKERs, 22 WARNINGs, 4 CONVENTIONs, 4 tracked NITs)
**Fixed:** 13 | **Deferred:** 13 | **Carried to follow-up (cap):** 1 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 5 WARNINGs, 1 CONVENTION, 2 NITs
**Self-generated:** 3 of the above (WidgetSnapshot.swift lines from 26c4b3e439 are not loop commits; counted by what was acted on: the comment claims)
- [WARNING] ios/Kosmos/WidgetSnapshot.swift:93 - first-launch match set lastWritten to p, not the kept team's time --> FIXED (f273aa10d1, hop back to main)
- [WARNING] ios/Kosmos/WidgetSnapshot.swift:94 - a failed save is not retried; not said in code --> FIXED (f273aa10d1, comment)
- [WARNING] ios/Kosmos/WidgetSnapshot.swift:82 - comment stated the UI-red cause as fact --> FIXED (f273aa10d1, claim deleted)
- [WARNING] ios.widget-wiring-11095.test.js - forget() in take() and the FreshInstall line unpinned --> FIXED (f273aa10d1)
- [WARNING] ios/LogicTests/widget/main.swift - publish/forget untested --> FIXED (f273aa10d1, injectable Store, in-memory tests, control)
- [CONVENTION] .claude/plans/widget-11095.md - design line stale after the async move --> FIXED (f273aa10d1)
- [NIT] WidgetSnapshot.swift:85 - queue named keychain --> renamed writer (f273aa10d1)
- [NIT] WidgetSnapshot.swift:112 - WidgetCenter off main unstated --> no claim added (unguarded)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] WidgetSnapshot.swift:104 - a save failing on a locked keychain waits 15 min --> DEFERRED: the accepted bounded trade, documented
- [WARNING] WidgetSnapshot.swift:107 - interleaving of two publishes untested --> FIXED (aa430bd8f7, test with control)
- [WARNING] KosmosWidget.swift:57 - any keychain error reads signed out --> DEFERRED: "locked" would mislabel a mis-signed build forever; rare
- [WARNING] KosmosWidget.swift - names on a locked phone --> DEFERRED: by choice, recorded 12-21 in the plan
- [CONVENTION] plan Before merge gate on PigeonPete's profile --> DEFERRED: already recorded in the plan
- [NIT] TeamWidgetLogic.swift:13 kind parity (already checked), wiring test wrap, run-widget.sh trap

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] KosmosWidget.entitlements:6 - widget holds the whole shared group incl. mac-session --> DEFERRED: recorded in the plan as an accepted trade with its weakest premise and fix
- [WARNING] WidgetSnapshot.swift - a busy board writes and reloads every 5 s on line changes --> FIXED (e7cd83ae12, onlyLines, 60 s, tested with controls)
- [WARNING] BoardClient.swift:2654 - a 403 refusal kept the widget's team --> FIXED (e7cd83ae12, forget on 403, pinned)
- [NIT] fresh-install loose assertion, same-second race, run-widget dir note, .stillThere reload

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING (new), 3 WARNINGs (duplicates), 3 NITs
**Self-generated:** 0 of the above
- [WARNING] WidgetSnapshot.swift:98 - assert(main) if take() is reached off main --> DEFERRED: every caller traced (ContentView SwiftUI handlers, the web view's message handler, Settings), all main
- Duplicates of deferred: names and count under redaction, failed save

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above
- [WARNING] WidgetSnapshot.swift - forget then same-second republish takes back the deleted team's time --> FIXED (626a648ef5, forgets counter, test with control)
- [WARNING] plan - the CI hypothesis is unmeasured --> DEFERRED: measured only by a push (later refuted, iteration 7)
- [NIT] BoardClient.swift:960 teamShown comment too broad --> FIXED (626a648ef5)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] WidgetSnapshot.swift - lines stored for all 12 agents --> FIXED (b4e3ee1ee8, linesKept == shownInMedium, tested)
- [WARNING] SessionKeychain.swift save fallback - a failed save is invisible --> FIXED (b4e3ee1ee8, NSLog)
- [WARNING] project.pbxproj MARKETING_VERSION x6 --> DEFERRED: the project's pattern; its check fails loud
- [CONVENTION] plan present --> no action

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 5 NITs
**Self-generated:** 1 of the above (the plan's hypothesis text, written this loop)
- [WARNING] plan:19 - the UI-red hypothesis cannot hold: sample-board UI tests never reach publish --> FIXED (35c5c42ca4, plan rewritten with what was measured: 0.95x main's per-test time, other branches' one-off reds)
- [WARNING] PushNotificationManager.swift:245 - an in-flight read can write the old team back for one run-loop turn after a Sign out --> DEFERRED: closes itself via forgetToday; recorded in the plan with its weakest premise
- [CONVENTION] proof file stale --> this file
- [NIT] README forget paths --> FIXED (35c5c42ca4); store isolation, same(asKept:) test-only, KosmosApp double delete, isOld twice

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING (new), 3 WARNINGs (duplicates of deferred), 1 CONVENTION, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] BoardClient.swift:2651 / WidgetSnapshot.swift:131 - a polling 401/403 state re-forgets an empty team each read --> CARRIED to #11095 (cap; low confidence the poll continues)
- Duplicates: failed save, keychain errors read signed out, shared keychain group (all deferred above)
- [CONVENTION] plan mixes history with design --> DEFERRED: readability only

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | WidgetSnapshot.swift:93 | BRANCH | first-launch time | FIXED | f273aa10d1 |
| 2 | 1 | WARNING | WidgetSnapshot.swift:94 | BRANCH | failed save unstated | FIXED | f273aa10d1 |
| 3 | 1 | WARNING | WidgetSnapshot.swift:82 | BRANCH | cause stated as fact | FIXED | f273aa10d1 |
| 4 | 1 | WARNING | ios.widget-wiring-11095.test.js | BRANCH | two forgets unpinned | FIXED | f273aa10d1 |
| 5 | 1 | WARNING | LogicTests/widget/main.swift | BRANCH | publish/forget untested | FIXED | f273aa10d1 |
| 6 | 1 | CONVENTION | plans/widget-11095.md | BRANCH | design line stale | FIXED | f273aa10d1 |
| 7 | 2 | WARNING | WidgetSnapshot.swift:104 | BRANCH | locked-keychain save | DEFERRED | bounded trade |
| 8 | 2 | WARNING | WidgetSnapshot.swift:107 | SELF | interleaving untested | FIXED | aa430bd8f7 |
| 9 | 2 | WARNING | KosmosWidget.swift:57 | BRANCH | keychain errors | DEFERRED | rare; locked mislabels |
| 10 | 2 | WARNING | KosmosWidget.swift | BRANCH | names when locked | DEFERRED | by choice 12-21 |
| 11 | 2 | CONVENTION | plans/widget-11095.md | BRANCH | merge gate | DEFERRED | recorded |
| 12 | 3 | WARNING | KosmosWidget.entitlements:6 | BRANCH | shared group | DEFERRED | plan + #11095 |
| 13 | 3 | WARNING | WidgetSnapshot.swift | BRANCH | line-change writes | FIXED | e7cd83ae12 |
| 14 | 3 | WARNING | BoardClient.swift:2654 | BRANCH | 403 keeps team | FIXED | e7cd83ae12 |
| 15 | 4 | WARNING | WidgetSnapshot.swift:98 | BRANCH | take() off main | DEFERRED | callers traced |
| 16 | 5 | WARNING | WidgetSnapshot.swift | SELF | same-second race | FIXED | 626a648ef5 |
| 17 | 5 | WARNING | plans/widget-11095.md | SELF | hypothesis unmeasured | DEFERRED | refuted in 7 |
| 18 | 5 | NIT | BoardClient.swift:960 | BRANCH | comment too broad | FIXED | 626a648ef5 |
| 19 | 6 | WARNING | WidgetSnapshot.swift | BRANCH | lines for 12 | FIXED | b4e3ee1ee8 |
| 20 | 6 | WARNING | SessionKeychain.swift | BRANCH | silent failed save | FIXED | b4e3ee1ee8 |
| 21 | 6 | WARNING | project.pbxproj | BRANCH | version x6 | DEFERRED | fails loud |
| 22 | 7 | WARNING | plans/widget-11095.md:19 | SELF | hypothesis refuted | FIXED | 35c5c42ca4 |
| 23 | 7 | WARNING | PushNotificationManager.swift:245 | BRANCH | sign-out window | DEFERRED | one turn, plan |
| 24 | 7 | CONVENTION | pre-challenge.md | BRANCH | proof stale | FIXED | this file |
| 25 | 7 | NIT | ios/README.md | BRANCH | forget paths | FIXED | 35c5c42ca4 |
| 26 | 8 | WARNING | BoardClient.swift:2651 | BRANCH | re-forget empty | CARRIED | #11095 |
| 27 | 8 | CONVENTION | plans/widget-11095.md | BRANCH | readability | DEFERRED | readability |

### Outstanding questions (ASKED, still unresolved when the run ended)
- None.

### NITs (non-blocking, across all iterations)
- WidgetCenter off-main note (1), kind parity already checked (2), wiring-test wrap (2, 6), run-widget trap (2), fresh-install loose assertion (3), run-widget dir note (3), .stillThere no reload (3), colour-only dots (4), store isolation under Swift 6 (5, 7), isOld called twice (5, 7), same(asKept:) test-only (7), KosmosApp double delete (5, 7), plist key parity (8), Release asserts (8)

### Strengths (across all iterations)
- One serial writer queue keeps a write and a later forget in order; the comparison stays on main (1-8)
- Writer and reader compiled together in run-widget.sh, so a form drift fails on a Mac (3, 5, 8)
- Every source pin carries a control that removes the line and must then miss (3, 5, 6, 8)
- Signing chain covers the third target end to end, each refusal with a failing fixture (1, 3, 4, 6, 7, 8)
- Privacy: lines only for shown rows, hidden under redaction and after an hour (5, 6, 7, 8)

### Checks on this head
- ios/LogicTests/run-widget.sh: VERDICT PASS; each new rule with a control run against a broken copy (3 controls FAIL as they should)
- ios/LogicTests/run.sh: 3434/3434 (at e7cd83ae12; later commits touch WidgetSnapshot, its test and comments only)
- node ios.*.test.js: 226/226; guard tests 38/38; server.room-paged-7032 12/12
- validation_log_run_or_skip: PASSED, hash 812b6b3c4a5c
