---
pre_challenge: true
method: challenge-loop
branch: chatkeep-8046
diff_hash: e717ddcaac2f5c7311914a9dee38d1f4dcbaa874db7adf15a738409bd4971dee
validation: passed
subdir_audit: passed
timestamp: 2026-12-07T01:34:50Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5, on the branch rebased onto origin/android-shell-8046 at b2d8f9897f (#10267 merged).
**Converged:** Yes. Round 5 (opus) raised NITs only; two were fixed in b5704fca3c (a comment that claimed an
ordering Compose does not guarantee, and the web-route limit in the plan) before the final validation.
**Diff reviewed:** `git diff origin/android-shell-8046...HEAD` (the PR's base). The hash above is the hook's
`origin/main...HEAD` form, which also carries the shell branch's own commits.
**Final validation:** b5704fca3c (clean tree), Gradle testDebugUnitTest + assembleDebug through
tools/queued-heavy.sh: 564 tests, 0 failures, 0 errors, 0 skipped, 564 = the `@Test` count in app/src/test.
Read-only API 35 emulator (port 5590), AgentsHostFixtureActivity at the same head: chat open after a rotation
(recreation logged) and after rotating back; controls: Back closes to the list, a rotation then brings no chat
back; FATAL=0. Since then: the plan's Verified section and the screenshots only.
**Reviewer models:** opus (rounds 1, 3, 5), sonnet (rounds 2, 4).
**Rebase after convergence:** onto origin/android-shell-8046 at 8814d92986 (#10295, room bubbles; it changes only
RoomsLogic, RoomsPoller, RoomsHost, RoomsScreen and their tests, none of this branch's files). `git range-diff`
shows all nine commits identical (`=`), so the reviewed change is byte-for-byte the same; the hash above is
recomputed for the new base. Validation again at the rebased 03423cbf0e: Gradle 582 tests, 0 failures, 0 errors,
0 skipped (582 = the `@Test` count), and the same emulator reading, FATAL=0.

### Per-Iteration Breakdown

#### Iteration 1 (opus)
- [WARNING] AgentsHost.kt: a saved chat could outlast a sign-in (process death, saved session unreadable, sign-in
  screen first, BoardHost composes after and consumes the saved value). FIXED in fddadb8812: BoardApp passes
  `restoreChat = savedToken != null`.
- [WARNING] AgentsLogic.kt chatRestored: no check against seenMac/listMac. FIXED: refused for another Mac; tested.
- [WARNING] AgentsLogic.kt afterRead: an ended read with no list kept a chat put back. FIXED: it drops it; tested.
- [WARNING] plan: a launch page settling on another Mac closes the chat. FIXED: stated as a limit in the plan.
- [NIT] stale "no step builds" comments, an empty "()" in a test message, no poller-level test, fixture comment
  overstated "no request leaves", uncommitted plan line. All FIXED (AgentsPollerTest.aChatPutBackShowsOnceItsListIsRead).

#### Iteration 2 (sonnet)
- [WARNING] AgentsHost.kt: the save effect read the pre-restore snapshot and saved null for a frame. FIXED in
  93348c902a: it saves `poller.state.value.chat`.
- [WARNING] a chat put back but never drawn stays saved. Kept on purpose; FIXED as a plan statement.
- [WARNING] ChatHost.kt reopen comment overstated the guarantee (flag-to-hand-back race). FIXED: reworded.
- [CONVENTION] no device reading recorded. FIXED: the emulator reading is in the plan's Verified section.
- [NIT] BoardHost restoreChat default: FIXED (no default). [NIT] fixture stacking: DEFERRED, debug only, the
  setContent root stacks children and nothing depends on it.

#### Iteration 3 (opus)
- [WARNING] AgentsLogic.kt afterRead: one 401 (or no cookie) right after a recreation drops the restored chat, no
  grace. Kept on purpose (the person lands on the list, draft kept); FIXED as a pinned test in AgentsTabTest and a
  plan statement (7e349791db).
- [NIT] restoreChat default true on AgentsHost: FIXED (required). [NIT] the restore's ordering unstated: FIXED with a
  comment (corrected again in round 5). [NIT] Saver reading the poller directly: DEFERRED (a one-frame window needing
  a tap and a save in the same frame). [NIT] chatFromSaved does not validate the Mac origin: DEFERRED, a chat is
  drawn and read only when its Mac equals listMac, which comes from a validated seenMac.

#### Iteration 4 (sonnet)
- [WARNING] device reading of the wiring: DUPLICATE of round 2's CONVENTION (Verified section).
- [WARNING] restore keyed on poller, not restoreChat: DEFERRED. restoreChat is from a remembered savedToken and the
  poller from a constant host, both fixed for the activity; re-keying on restoreChat could only restore on a flip to
  true, the opposite of the guard.
- [WARNING] no-grace drop: DUPLICATE of round 3.
- [WARNING] web sign-in to another account with the keystore session unchanged: FIXED as a plan statement
  (bfd78c767e); a chat put back is only drawn on the same Mac.
- [CONVENTION] required restoreChat after the defaulted modifier: FIXED (reordered).
- [NIT] effect-key pointer comment, fixture cookie clear: DEFERRED (already explained; debug only).

#### Iteration 5 (opus)
- No BLOCKER, WARNING or CONVENTION. Converged.
- [NIT] the ordering comment claimed composition runs before BoardHost's push effect, which Scaffold does not
  guarantee: FIXED in b5704fca3c (safe in either order: a recreation reads no tap, and chatRestored refuses over a
  board page). [NIT] web-route users get no chat back: FIXED in the plan. [NIT] idempotence note: FIXED in the same
  comment. [NIT] fixture cookie: DEFERRED (debug only, documented).

### Final Ledger

| # | Round | Category | Where | Outcome |
|---|---|---|---|---|
| 1 | 1 | WARNING | AgentsHost / MainActivity | fixed: no restore across a sign-in |
| 2 | 1 | WARNING | AgentsLogic.chatRestored | fixed: other Mac refused |
| 3 | 1 | WARNING | AgentsLogic.afterRead | fixed: ended read drops a chat put back |
| 4 | 1 | WARNING | plan | fixed: launch-page limit stated |
| 5 | 2 | WARNING | AgentsHost save effect | fixed: poller's own chat saved |
| 6 | 2 | WARNING | saved-but-undrawn chat | kept, stated in plan |
| 7 | 2 | WARNING | ChatHost reopen comment | fixed: reworded |
| 8 | 2 | CONVENTION | device reading | fixed: Verified section |
| 9 | 3 | WARNING | no-grace drop | kept, pinned by test, stated |
| 10 | 4 | WARNING | restore keyed on poller | deferred with reason |
| 11 | 4 | WARNING | web sign-in residual | fixed: stated in plan |
| 12 | 4 | CONVENTION | parameter order | fixed |

### Outstanding questions (ASKED, still unresolved when the run ended)

None.

### NITs (non-blocking, across all iterations)

Listed per iteration above; deferred ones carry their reason.

### Strengths (across all iterations)

Pure, unit-tested steps for every decision (chatRestored, savedChat/chatFromSaved, pageSettled, afterRead); the
existing gates (chatShown, polls, afterRead) reused rather than duplicated; refusals tested with assertSame; the NIT 1
decision measured and written with its weakest part; the fixture uses an unresolvable `.invalid` Mac and the app's
own plain-remember poller, so it exercises the real recreation path.
