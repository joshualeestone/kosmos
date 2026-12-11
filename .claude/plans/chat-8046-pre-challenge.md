---
pre_challenge: true
method: challenge-loop
branch: chat-8046
diff_hash: 7287024a908282bcb38e632051efeb8140ef7a5a44f6f4d1f04b60628a271e79
validation: passed (Gradle 466/0/0/0 at the follow-up head; repo helper last run at the earlier head, see below)
subdir_audit: passed
timestamp: 2026-12-06T10:29:46Z
iterations: 45
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 30 (28 on the slice, then 2 on the merge of agents-8046 at 8a4193c625)
**Converged:** Yes (iteration 28: zero new BLOCKERs, WARNINGs or CONVENTIONs after deduplication)
**Total findings (new, per the reviewers' tags):** 174 (0 BLOCKERs, 61 WARNINGs, 5 CONVENTIONs, 108 NITs)
**Fixed:** every WARNING and CONVENTION not listed under Deferred/Kept below | **Deferred/Kept:** listed below | **Asked (awaiting user):** 0

Reviewed range: the slice's own commits on origin/agents-8046 (6b18263d70...HEAD); the hash above is over
origin/main...HEAD as the gate computes it. Reviewer models alternated: odd iterations opus, even iterations sonnet.

**Validation of the final HEAD (ecb3e8aea1, code identical to 43a9282ca4):**
- `./gradlew --no-daemon :app:testDebugUnitTest :app:assembleDebug` under the heavy slot: exit 0; test XML 364 tests,
  0 failures, 0 errors, 0 skipped (expected 364, the count of `@Test` in app/src/test).
- Read-only boot of moto-g-play-2024-api35 on port 5590: all four fixtures in light and dark, 0 `FATAL EXCEPTION`;
  each shot matched the committed evidence pixel for pixel below the status bar, except the animated loading dots.
- Repo validation helper (type-check, lint-fix, test:pre-pr 485 tests / 484 pass / 0 fail / 1 skipped, build):
  PASSED, recorded clean for hash d12de36d3456; subdir CLAUDE.md audit passed.

**After the merge of agents-8046 at 8a4193c625 (merge 08a620176e, plan update 9316ffbf50):** the slice's own diff
against the new base is byte-identical to its diff against 6b18263d70. Gradle through tools/queued-heavy.sh on the
merged head: exit 0, 386 tests, 0 failures, 0 errors, 0 skipped (386 = `@Test` count). Repo validation helper on the
merged head: PASSED (test:pre-pr 485 / 484 pass / 0 fail / 1 skipped), recorded clean for hash 06922dbf0959; subdir
audit passed.

Rounds 11 to 27 were written during the 0.8.48 cut's hold on heavy work, so they were validated together at the end
(the 13.W1 line below); rounds 1 to 10 were each validated with Gradle as they went.

## Follow-up loop: the keyboard (Liu Kang m8233/m8239) and the merge of agents-8046 at ad90f90622

**Rounds:** 15 more (iterations 31 to 45), reviewers alternating opus (odd) and sonnet (even).
**Converged:** Yes. Round 13 found no new BLOCKER, WARNING or CONVENTION on the keyboard work; after the merge of
agents-8046, round 14 found the merge's integration gaps (fixed) and round 15 found only that the plan lacked the
build of round 14's head, recorded in 3949a4de55 with no code change.
**Reviewed range:** 1fe66e363d..HEAD (the keyboard commits 61dd216b1b to 89fb39371f, the merge 35d0395907, and
07c705a407 to 3949a4de55). The hash above is over origin/main...HEAD, as the gate computes it.

| Round | Model | New B/W/C | What it found, and what happened |
|---|---|---|---|
| 1-4 | opus, sonnet | 0/several/0 | the hold's restore and Home-and-back, the newest rows under the keyboard, first-open aim --> FIXED (61dd216b1b to 3239f506ca), measured on Android 14 and 15 |
| 5 | opus | 0/2/0 | a drag taking a follow over ended the watch; the capsule after it --> FIXED (323c75cc5b, 43311933e6) |
| 6 | sonnet | 0/1/0 | an unpaired let-go of the hold --> FIXED (ee1fa3df50) |
| 7 | opus | 0/1/0 | only the first frame of Android 15's animated shrink was followed --> FIXED (23472c265c) |
| 8 | sonnet | 0/2/0 | the capsule decided on a stale layout; a row arriving in the same frame --> FIXED (bc5b29cebd) |
| 9 | opus | 0/1/0 | the README claimed shots at code not yet built --> FIXED (1dfe9084f1, 71017b250e) |
| 10 | sonnet | 0/1/0 | the unpaired let-go threw in release --> FIXED (dfd74b1e59, ignored and tested) |
| 11 | opus | 0/1/0 | the capsule could stay up for good --> FIXED (31c637a832) |
| 12 | opus | 0/2/0 | a single new line after a drag was not offered; comments named the wrong takeover --> FIXED (b2467c4581) |
| 13 | sonnet | 0/0/0 new | repeats of known items (unbuilt, unbounded wait, only bookkeeping tested); a comment overstated --> FIXED (8caa784d01) |
| 14 | opus | 0/2/0 | after the merge: the bubble width read the phone's font scale, not the app's text size --> FIXED (b0d3570ff6); the plan lacked the merged build --> FIXED |
| 15 | sonnet | 0/1/0 | the plan's build line pointed at no build of b0d3570ff6 --> FIXED (3949a4de55, documentation only) |

The merged tree first failed TextSizeScopeGuardTest (466 tests, 1 failure): the long-press menu went inside
AppTextSizeScope (07c705a407). NITs kept: no test pins the 1.3 width threshold; the fixture draws outside AppTextSize,
so its menu uses the default step (named in the plan as not device-checked).

**Validation of the follow-up head:** `./gradlew --no-daemon :app:testDebugUnitTest :app:assembleDebug` through
tools/queued-heavy.sh at b0d3570ff6 (code identical to 3949a4de55): exit 0, test XML 466 tests, 0 failures, 0 errors,
0 skipped (466 = `@Test` in app/src/test). Android 15 readings and the keyboard shot retaken on a read-only
moto-g-play-2024-api35 (port 5590) from the wiring branch at 12737c8a6e, FATAL=0. The repo validation helper (the
node suite) was not rerun: the follow-up changes only android/ and the merge brings agents-8046 as validated in its
own PRs; CI's suite jobs run on this head.

### Per-Iteration Breakdown

Self-generated counts are 0 except where a finding cites a line written by an earlier round of this loop (noted).

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 5 WARNINGs, 1 CONVENTION, 6 NITs
**Self-generated:** 0
- [WARNING] ChatPoller.kt:146 - retryRow read state before the cookie suspend; a double tap could post twice --> FIXED (9577201cb3, race test red/green)
- [WARNING] ChatScreen.kt:135 - a send before the first read or while failed drew no bubble --> FIXED (9577201cb3)
- [WARNING] ChatPoller.kt:59 - an ended session stopped the loop and read as not answering --> FIXED (9577201cb3, host hands back to the board)
- [WARNING] ChatScreen.kt:156 - a send with no session put the words back over the box --> FIXED (9577201cb3)
- [WARNING] ChatPoller.kt:130 - a cancelled retry stuck on Sending --> FIXED (9577201cb3)
- [CONVENTION] android/README.md - no chat section --> FIXED (9577201cb3)
- [NIT] minute tick, ChatHost mac parameter, olderCount clamp (fixed); clear() caller, parenthesised links, seen cadence (plan)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
- [WARNING] ChatPoller.kt:150 - Try again after no answer sends even when its read fails --> FIXED (8aee0482cb: docs and a test pin the iPhone's BoardClient.retry behaviour, kept for parity)
- [WARNING] ChatScreen.kt:240 - follow-down decided from an unmeasured layout --> FIXED (8aee0482cb)
- [NIT] ticker only in front, fixture export comment (fixed); refusal copy for 4xx (left)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 1 CONVENTION, 6 NITs
- [WARNING] ChatPoller.kt:69 - an older read's answer could win over a newer one --> FIXED (31f094040c, read counter, test red/green)
- [WARNING] ChatHost.kt:36 - rotation dropped the poller and pending sends --> FIXED (31f094040c, ChatPollers)
- [WARNING] ChatPoller.kt:165 - retryRow with no session was silent --> FIXED (31f094040c)
- [WARNING] ChatLogic.kt:367 - a 401 on a send never set signedOut --> FIXED (31f094040c)
- [CONVENTION] chat-8046.md:7 - stale base sha --> FIXED (31f094040c)
- [NIT] note cleared on typing, links() doc, State.loading (fixed); placement, bold URL, Copy menu (plan)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 5 WARNINGs, 1 CONVENTION, 3 NITs
- [WARNING] ChatHost.kt:90 - stale signedOut on reopen bounced to the board --> FIXED (d28a7d2d32)
- [WARNING] ChatPoller.kt:97 - lastChecked set on failed reads --> FIXED (d28a7d2d32)
- [WARNING] ChatPoller.kt:101 - seen only once per run --> FIXED (d28a7d2d32)
- [WARNING] ChatPoller.kt:153 - retryPending sent after its read found the session ended --> FIXED (d28a7d2d32)
- [WARNING] ChatScreen.kt:244 - own send did not follow down --> FIXED (d28a7d2d32)
- [CONVENTION] plan and shot names drifted --> FIXED (d28a7d2d32)
- [NIT] no-break space folding (fixed with (?U), which crashed on a device: refixed in iteration 7), TalkBack labels (fixed)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 5 WARNINGs, 0 CONVENTIONs, 7 NITs
- [WARNING] ChatPoller.kt:201 - retryRow dropped flying before its read --> FIXED (26c381c99f, test red/green)
- [WARNING] ChatScreen.kt:167 - sends ran in the screen scope --> FIXED (26c381c99f, poller scope)
- [WARNING] ChatScreen.kt:350 - "Not sent" line not tappable --> FIXED (26c381c99f)
- [WARNING] ChatScreen.kt:310 - try-again touch size and semantics --> FIXED (26c381c99f)
- [WARNING] plan Verified cited stale counts --> FIXED (26c381c99f)
- [NIT] six fixed; reopen() in remember --> DEFERRED: must run before the host's first state read

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] ChatPoller.kt:105 - a 304 never cleared refused --> FIXED (834d1f6f2a)
- [WARNING] no test for an older Got after a newer 304 --> FIXED (834d1f6f2a)
- [WARNING] ChatScreen.kt:222 - follow-down composition race --> DEFERRED: counts come from one composition; live scrolling is on the not-device-verified list
- [WARNING] ChatLogic.kt:329 - a Kept pending older than the window never settles --> DEFERRED: a just-sent message is always the newest row
- [WARNING] ChatHost.kt:63 - clear() has no caller --> DUPLICATE of iteration 1 (wiring step; README note added)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 6 NITs
**Self-generated:** 1 (the (?U) regex from iteration 4)
- [WARNING] evidence shots stale --> FIXED (cea9267869, retaken on 5590)
- [WARNING] ChatHost.kt:46 - scope keyed on mac and session shared after clear() --> FIXED (cea9267869)
- [BLOCKER-class, found on device] ICU PatternSyntaxException on (?U) --> FIXED (cea9267869, plain character test)
- [NIT] six, all fixed (cea9267869)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 3 NITs
- [WARNING] ChatHost.kt:120 - a dead scope after clear() swallowed the send --> FIXED (d9b457f0ca)
- [WARNING] ChatPoller.kt:707 - a stale-dropped read falls through to a send --> no change: pending is rechecked against the newer read
- [CONVENTION] ChatLogic.kt:110 - misplaced KDoc --> FIXED (d9b457f0ca)
- [NIT] TalkBack time, time format, redundant read (fixed)

#### Iteration 9
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 5 NITs
- [WARNING] ChatPoller.kt:91 - re-seen missed behind a later row --> FIXED (2947f3570c)
- [WARNING] ChatPoller.kt:108 - refusal before the whole window kept the first page --> FIXED (2947f3570c)
- [WARNING] ChatHost.kt:70 - CookieManager throw crashed the loop --> FIXED (2947f3570c)
- [NIT] five, all fixed, including hand-listed spaces for ICU (launched on a device)

#### Iteration 10
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 2 NITs
- [WARNING] ChatHost.kt:78 - cookie hiccup treated as signed out --> FIXED (0b8b885602)
- [WARNING] ChatScreen.kt:232 - capsule on an older-rows prepend --> FIXED (0b8b885602)
- [WARNING] ChatPoller.kt:134 - deliver caught only cancellation --> FIXED (0b8b885602)
- [NIT] main-thread README (fixed); LocalClipboardManager deprecation --> DEFERRED: the base's Compose version

#### Iteration 11
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 7 NITs
- [WARNING] ChatPoller.kt:92 - whole window's older agent rows counted as new --> FIXED (4991ef9393, test)
- [NIT] three fixed; DEFERRED: same-millisecond id collision, Taken with no after (iPhone rule), U+001C-001F, non-ASCII hosts not linked (fails closed)

#### Iteration 12
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 1 CONVENTION, 2 NITs
- [WARNING] ChatPoller.kt:289 - retryRow had no catch --> FIXED (55e40cc301)
- [WARNING] ChatPoller.kt:97 - run/readOnce unguarded --> FIXED (55e40cc301)
- [WARNING] ChatLogic.kt:355 - Taken dropped once any newer row arrives --> KEPT: iPhone parity
- [WARNING] ChatLogic.kt:412 - link class JVM vs ICU --> FIXED (55e40cc301)
- [CONVENTION] HEAD unvalidated --> DEFERRED to the heavy-work hold; resolved by the final validation above

#### Iteration 13
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 5 WARNINGs, 0 CONVENTIONs, 7 NITs
- [WARNING] rounds 11-12 not built or launched --> DEFERRED (0.8.48 heavy-work hold); RESOLVED by the final Gradle run and device launch above
- [WARNING] plan claimed validation after every round --> FIXED (5493b120be)
- [WARNING] ChatPoller.kt:100 - seen after the chat closed --> FIXED (5493b120be)
- [WARNING] ChatPoller.kt:62 - seen before any read worked --> FIXED (5493b120be)
- [WARNING] ChatHost.kt:110 - two run loops on one poller --> FIXED (5493b120be)
- [NIT] five fixed (8ae0c6a618 for the space list); agentRunning check --> DEFERRED to the wiring step

#### Iteration 14
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 (the iteration-13 run guard)
- [WARNING] ChatPoller.kt:62 - the run guard could stall after rotation --> FIXED (e91039f1cf, generation takeover)
- [NIT] U+200B dropped (fixed)

#### Iteration 15
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 6 NITs
- [NIT] six, all fixed (eaf5ad8283)

#### Iteration 16
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
- [NIT] local now shadowed the clock --> FIXED (33f84050c5); ChatPollers never evicts --> DEFERRED: bounded by the number of agents

#### Iteration 17
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] ChatScreen.kt:172 - two taps in one frame sent twice --> FIXED (34a6f8251d)
- [WARNING] ChatPoller.kt:98 - a dropped first page delayed the whole window --> FIXED (34a6f8251d)
- [NIT] four, all fixed

#### Iteration 18
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
- [WARNING] ChatScreen.kt - capsule text contrast about 1.9:1 --> FIXED (92184523c4)
- [NIT] two fixed

#### Iteration 19
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
- [WARNING] ChatPoller.kt:118 - an undated or older question not marked seen --> FIXED (6dbc657272, test)
- [NIT] five, all fixed

#### Iteration 20
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 1 NIT
- [WARNING] ChatPoller.kt:229 - no test for failed, then 401, then reopen and retry --> FIXED (c8d2bfc9f5)
- [WARNING] ChatPoller.kt:103 - seen relies on lifecycle timing --> no change: holds as written

#### Iteration 21
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 (the iteration-19 newAsk rule)
- [WARNING] ChatPoller.kt:129 - newAsk counted old questions under the first page --> FIXED (7780a2724f, by date, test)
- [NIT] scroll before load (fixed); edge-to-edge and URI limits (plan)

#### Iteration 22
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
- [WARNING] ChatPoller.kt:126 - seen blocked the retry reads --> FIXED (c2ed97618d)
- [WARNING] ChatLogic.kt:402 - word match with no after and no at --> KEPT: iPhone parity

#### Iteration 23
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 7 NITs
**Self-generated:** 1 (the iteration-22 scroll)
- [WARNING] ChatScreen.kt:283 - Int.MAX_VALUE scroll on every opening --> FIXED (284daf113d, measured scrollBy)
- [WARNING] ChatPoller.kt:129 - a failed seen never retried --> FIXED (284daf113d, test)
- [NIT] three fixed; TalkBack outcome announcement --> DEFERRED (plan follow-up)

#### Iteration 24
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
- [WARNING] ChatPoller.kt:315 - a retryRow 401 said could not send --> FIXED (91c2085cd1, test)

#### Iteration 25
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
- [WARNING] chat-8046.md:115 - Verified read as covering HEAD --> FIXED (bab989329e)
- [NIT] seen 4xx not retried (fixed, test), data classes (fixed), wording difference noted in the plan

#### Iteration 26
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 1 NIT
- [WARNING] ChatPoller.kt:239 - Failed(reason) retries without reading first --> FIXED (cc86100dc2, comment: the iPhone does the same)
- [WARNING] ChatHost.kt:73 - no main-thread assertion --> no change: stated in the class doc

#### Iteration 27
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
- [WARNING] ChatScreen.kt:279 - onlyOlder hid an agent reply --> DUPLICATE of an iteration-23 nit, now FIXED (43a9282ca4)
- [NIT] canSendAgain with files (fixed, control row), blocked survives rotation (fixed)

#### Iteration 28
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 1 NIT
**Converged** - every WARNING deduplicated (validation, clear(), Try again parity); one cosmetic NIT left.

#### Iteration 29 (merge round)
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION, 5 NITs
**Self-generated:** 0
- [WARNING] chat-8046.md:120 - Verified covered 43a9282ca4, not the merged head --> FIXED (9316ffbf50: Gradle on the merged head recorded)
- [CONVENTION] chat-8046.md:7 - Base section still named 6b18263d70 --> FIXED (9316ffbf50)
- [NIT] macHeaders duplicates Agents.macRequest's headers; signed-out with a shown thread when the host stays composed; `blocked` not keyed on the agent; no-op onClick on a sent bubble; exported debug fixture (left; the host and keying belong to the wiring step)

#### Iteration 30 (merge round)
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 0 NITs after deduplication
**Converged** - its WARNINGs were the clear() caller (ledger #1) and [words](url) showing only the words (iPhone and board parity, also Raiden's review NIT); its CONVENTION was the proof file being committed (the established pattern on the 8046 branches); its NITs repeat parenthesised URLs and the deliberate seen 4xx rule.

### Final Ledger (deferred and kept items)

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | NIT/WARNING | ChatHost.kt | BRANCH | ChatPollers/ChatDrafts.clear() have no caller | DEFERRED | the Agents-tab wiring step calls both on an account change; README and plan say so |
| 2 | 2 | WARNING | ChatPoller.kt:150 | BRANCH | Try again after no answer can send twice | KEPT | iPhone BoardClient.retry parity, pinned by a test |
| 3 | 5 | NIT | ChatHost.kt:49 | BRANCH | reopen() in remember during composition | DEFERRED | must run before the first state read |
| 4 | 6 | WARNING | ChatScreen.kt:222 | BRANCH | follow-down composition race | DEFERRED | same composition; live scroll not device-verified |
| 5 | 6 | WARNING | ChatLogic.kt:329 | BRANCH | Kept pending outside the window | DEFERRED | a just-sent message is the newest row |
| 6 | 12 | WARNING | ChatLogic.kt:355 | BRANCH | Taken dropped on any newer row | KEPT | iPhone parity |
| 7 | 22 | WARNING | ChatLogic.kt:402 | BRANCH | word match with no after and no at | KEPT | iPhone parity |
| 8 | 13 | WARNING | (all) | BRANCH | rounds 11-27 unvalidated | FIXED | final Gradle 364/0/0/0 and device launch, ecb3e8aea1 |
| 9 | 10 | NIT | ChatScreen.kt | BRANCH | LocalClipboardManager deprecated | DEFERRED | base's Compose version |
| 10 | 11 | NIT | ChatLogic.kt | BRANCH | U+001C-001F count as space; non-ASCII hosts | DEFERRED | negligible; fails closed |
| 11 | 13 | NIT | ChatPoller.kt | BRANCH | retryPending ignores agentRunning | DEFERRED | the wiring passes agentRunning |
| 12 | 16 | NIT | ChatPollers | BRANCH | never evicts | DEFERRED | bounded by the number of agents |
| 13 | 23 | NIT | ChatScreen.kt | BRANCH | TalkBack does not announce Try again's outcome | DEFERRED | plan follow-up (live region) |

### Outstanding questions (ASKED, still unresolved when the run ended)
- None.

### NITs (non-blocking, across all iterations)
- [NIT] parenthesised and bold URLs, PendingPlace placement, long-press on real rows, olderCount not drawn (plan, iterations 1 and 3)
- [NIT] Chat.Thread shadows java.lang.Thread (iteration 24), duplicated space set and max width (iterations 26, 28)
- [NIT] text glyphs instead of vector icons, items() rebuild cost, sameDay Calendar cost, unstable MessageRow params (left)

### Strengths (across all iterations)
- Every race fix landed with a test that was red on the old code and green on the fix.
- iPhone parity is cited at each deliberate difference, so a kept behaviour is traceable to BoardLogic/BoardClient.
- The one device-only defect (ICU (?U)) was caught by launching on an emulator, and the rule is now in the plan.
