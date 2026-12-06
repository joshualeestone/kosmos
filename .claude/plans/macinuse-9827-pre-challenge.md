---
pre_challenge: true
method: challenge-loop
branch: macinuse-9827
diff_hash: 3b1f63cd5bc1c7836b6189234def0403a8a1b0925532728e94f231d892d2d8c2
validation: passed
subdir_audit: passed
timestamp: 2026-12-06T05:14:15Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**Scope:** kosmos#9827, three pieces in Splinter's order (12:41 and 12:55): (A) each Mac app viewing a board reports its notice state on the status poll and the board logs it, so "I never got one" can be read on the board; (B) Settings > Computer > Notifications on this computer says the state (never asked, not allowed, allowed but silent, allowed, too-old app) with one button each (Ask macOS now, Open System Settings, Send me a test notification); (C) while a Mac a person is at can show Kosmos's own notice, a replied phone push waits up to 12 s and is dropped if that Mac showed it.
**Iterations:** 5 blind rounds (general-purpose reviewer, fresh each round, given intent and not my reasoning).
**Converged:** Yes. Round 5 found nothing high or medium; its one cheap low (shown for an alerts-None notice) is fixed, its other two lows are accepted below.
**Validation:** 4242 tests in the related set pass (every test file naming the status route, the notice bridge, phonenotify, mobile-shots, permission asks, the Dock badge, Sec-Fetch-Site and the Guide marker). Mac app notice self-test: 51 rows good. Perturbation controls: the hold off fails 4 tests; shown dropping nothing fails 3; the page-fetch guard loosened fails 2; the Ask button offered on every state fails 4; the log remembering before writing fails 1.

### Per-Iteration Breakdown

#### Iteration 1
- [WARNING] an agent holding the board token could quiet its own phone push --> FIXED (5518107dd7: Sec-Fetch-Site same-origin required on all three paths; a forged header is accepted risk, as the same token can switch phone notices off)
- [WARNING] Open System Settings did nothing on 0.8.45 to 0.8.48 apps --> FIXED (5518107dd7: buttons only for an app that reports state)
- [WARNING] two Macs in different states would log every poll --> FIXED (5518107dd7, then capped in 0102a5b4c5)
- [WARNING] the status hook ran before the route's sibling refusals --> FIXED (same-origin excludes siblings)

#### Iteration 2
- [WARNING] the mini's idle app could say shown and drop the push the laptop still needed --> FIXED (0102a5b4c5: shown only from a Mac a person is at)
- [WARNING] a Focus-hidden notice counts as shown --> ACCEPTED (reading Focus needs its own permission; on the card)
- [NIT] one Mac changing back was not logged --> FIXED (0102a5b4c5)
- [NIT] shown to a page that switched boards in milliseconds; holds do not call onResult; Kosmos+ pages can press the three fixed buttons --> ACCEPTED

#### Iteration 3
- [WARNING] a change over the log cap was remembered and never written --> FIXED (68bd41e6ac)
- [NIT] hold timer not unref'd --> FIXED (68bd41e6ac)
- [NIT] "quit and reopen" true only with a newer app on disk --> FIXED (wording says update if it stays)
- [NIT] a shown drops every held reply of that agent --> ACCEPTED (two replies in one poll gap and a failed notice)

#### Iteration 4
- [NIT] a Guide reply waited 12 s for nothing --> FIXED (b564659a3c)
- [NIT] the box stayed stale up to 60 s after a message's permission ask --> FIXED (b564659a3c)

#### Iteration 5
- [NIT] shown sent for an alerts-None notice --> FIXED (c78688f871)
- [NIT] board and page name the Guide by different rules (a Guide with no marker waits 12 s) --> ACCEPTED
- [NIT] a LAN viewer logs as "on this Mac" --> ACCEPTED (log wording only)

**Re-hashed after review:** only .claude/plans/macinuse-9827.md (the plan) was added after round 5; no code changed.

**Weakest premise:** the cause of Josh's report (an old app on his laptop) is reasoned from code, not measured; this branch's log is what will measure it once the mini runs the release.


**Re-hashed 12-05 14:49 after CI red on dc02a316e4**, three repo-wide checks: three box sentences said "this Mac" (now "this computer", Josh's #1004 rule); server.macinuse-9827.test.js now requires tmpscope first (#9104); and the box's button-loop variable `msg` was renamed `said`, so render-unread-edge-3743 and render-agentdm-3414's surface token is untouched (#2518 gate now 0). Wording and a rename, no behaviour change; the 9827 tests, the three failed lints and 30 repo-wide lint files pass (651 tests).

### Iteration 6 (after rebasing onto main 1ca270b00f, 12-05 23:1x CST)
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
The rebase met main's early first status answer (kosmos#9672 slice 3) in web/index.html and new excused seams in engine.reachable.test.js. Both sides kept: the first poll reuses the early answer, later polls carry the Mac-in-use query; all excused seams kept. Validation then found the native-app.macinuse-9827 pin on the old poll line, updated in 4edfeb1587; full validation passed (4,867 tests, 0 fail).
- [NIT] web/index.html:29301 - the early first answer carries no Mac-in-use query, so the first 5 s after a load is not held (stated in a comment)
- [NIT] engine/phonenotify.js:88 - "shown" drops every held push for that session, whichever message it names
- [NIT] engine/phonenotify.js:803 - happened() docblock does not mention a held replied push returning true
**Converged** - no new actionable findings.
