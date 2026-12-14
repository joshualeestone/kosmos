---
pre_challenge: true
method: challenge-loop
branch: react-8046
diff_hash: 6f2879edb92386ff560cd044a5e8be16924b58e2e4ee8c4bead9b350f8145d8c
validation: passed
subdir_audit: passed
timestamp: 2026-12-08T07:37:14Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4, on android-shell-8046 at 1dabaaa090 (part 3 squashed from its earlier review history and rebased onto
it as f6ba86825b, after part 2 merged as #10461; the earlier proof, written before the rebase, was dropped). Under
Splinter's 8-round cap (Liu Kang m8970).
**Converged:** Yes. Iteration 4 raised one WARNING that repeats iteration 2's two deferred findings (the repaint races,
the plan's named weakest part), plus NITs.
**Total findings:** 6 actionable (0 BLOCKERs, 5 WARNINGs, 1 CONVENTION), plus 2 WARNINGs that repeated earlier ones; 11 NITs.
**Fixed:** 4 | **Deferred:** 2 | **Asked (awaiting user):** 0
**Diff reviewed:** `git diff origin/android-shell-8046...HEAD` (the PR's base). The hash above is the hook's
`origin/main...HEAD` form.
**Final validation:** 30d88b5b01 (the last code change), Gradle testDebugUnitTest + assembleDebug through
tools/queued-heavy.sh: 865 tests, 0 failures, 0 errors, 0 skipped (ChatReactTest 17, ChatReplyTest 15, ChatPollerTest
43); the emulator run in the same turn: CHECKS_WRONG=0, FATAL 0, including the new pill under a file message's cards.
After it: the plan, the evidence README and its shots only. The validation helper is not used in this repo's Android
lane: the full suite goes through the shared heavy queue.
**Reviewer models:** opus (iterations 1, 3), sonnet (iterations 2, 4).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] ChatScreen.kt:1094: E1's file-row branch (FilesBubble cards, new on this base) draws no pills, though the iPhone shows them under the cards --> FIXED (30d88b5b01: ReactionPills under FileCards, tappable on the agent's own; fixture `--es show reactfiles`; run.sh check)
- [WARNING] android/README.md:71: says a message with files is drawn as one line until slice E --> FIXED (30d88b5b01)
- [WARNING] plan:39 and evidence README: Verified cites 1a0d4bd158, not an ancestor after the rebase --> FIXED (rerun at 30d88b5b01: 865/0, CHECKS_WRONG=0; plan, README and shots in 49869a4c80)
- [CONVENTION] 540dc3fef2: subject used a colon, not "--" --> FIXED (never pushed; folded into 30d88b5b01)
- [NIT] evidence README: "every check says YES" predates the self-check --> applied in 49869a4c80
- [NIT] ChatPoller.kt:528: press()'s finally clears note but not reactNote (harmless: a null note never matches)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] ChatPoller.kt:569: two toggles on one message answered out of order paint the older pill list until the next read --> DEFERRED: recorded in the plan, the iPhone's too; the next read (5 s) corrects it
- [WARNING] ChatPoller.kt:565: a read in flight when the answer lands can paint the old pills back for one read --> DEFERRED: the plan's named weakest part, the iPhone's too, with what would change it (a flicker seen on a device)
- [NIT] reactNote identified by string compare
- [NIT] the pill's face is smaller than its 44 dp target (worth a comment)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 (1 WARNING, #3 again: the evidence README cites 1a0d4bd158 and has no file-pill shot; #3 was waiting on the build then)
**Self-generated:** 0
**Duplicates of prior findings:** 1 (fixed with #3 in 49869a4c80)
- [NIT] a react with no gate session is refused, not handed back to sign in (as send; worth a comment)
- [NIT] a file message's pills can be removed with TalkBack but nothing can be added there --> named in the README and plan (49869a4c80), with E1's file-row menu follow-up
- [NIT] run.sh resolves a relative output folder under android/
- [NIT] QuickReactions' KDoc on wrapping inside a menu

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 (1 WARNING repeating #5 and #6, deferred)
**Self-generated:** 0
**Converged** — no new actionable findings.
- [NIT] ChatPoller.kt:528 reactNote again; [NIT] key(pill.emoji) assumes unique emoji; [NIT] file rows' quick reactions and TalkBack actions (deferred, documented)

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | ChatScreen.kt:1094 | BRANCH | no pills on E1's file rows | FIXED | 30d88b5b01 |
| 2 | 1 | WARNING | android/README.md:71 | BRANCH | stale "one line until slice E" | FIXED | 30d88b5b01 |
| 3 | 1 | WARNING | plan:39, evidence README | BRANCH | Verified on a sha since rebased | FIXED | 865/0 at 30d88b5b01; 49869a4c80 |
| 4 | 1 | CONVENTION | 540dc3fef2 | BRANCH | commit subject format | FIXED | folded into 30d88b5b01 |
| 5 | 2 | WARNING | ChatPoller.kt:569 | BRANCH | answers out of order repaint older pills | DEFERRED | in the plan; iPhone the same; next read corrects |
| 6 | 2 | WARNING | ChatPoller.kt:565 | BRANCH | a read in flight repaints old pills once | DEFERRED | the plan's weakest part; iPhone the same |

### Outstanding questions (ASKED, still unresolved when the run ended)
- None.

### NITs (non-blocking, across all iterations)
- press()'s finally leaves reactNote while clearing note (iterations 1, 4)
- reactNote is matched to note by string (iteration 2)
- the pill's face is smaller than its 44 dp target, uncommented (iteration 2)
- a react with no gate session is a refusal, not a hand-back, uncommented (iteration 3)
- file messages: pills only, no quick reactions or TalkBack React with until E1's file-row menu (iterations 3, 4)
- run.sh: a relative output folder lands under android/ (iteration 3)
- QuickReactions' KDoc on wrapping inside a menu (iteration 3)
- key(pill.emoji) assumes unique emoji per message (iteration 4)

### Strengths (across all iterations)
- parseReactions, quickReactions, reactRequest, reactResult and withReactions are line-for-line ports of BoardLogic.swift (every iteration)
- Reaction state lives in the poller: it survives a rotation and the answer lands after the chat closes; one toggle per pill at a time (iterations 2, 4)
- reactNote makes "the next reaction clears only its own refusal" sound, with tests for the awkward cases (iterations 1, 3)
- Pills are plain words where a tap does nothing, and only the person's own is marked selected (iterations 1, 3, 4)
- run.sh counts its own wrong answers (iteration 3)
