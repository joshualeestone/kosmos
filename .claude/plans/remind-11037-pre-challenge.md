---
pre_challenge: true
method: challenge-loop
branch: remind-11037
diff_hash: fcf19482a51d9a3878f845e891dc125dca4e1cbe2fc9d671b46e084c5e079abb
validation: passed
subdir_audit: passed
timestamp: 2026-12-14T05:31:37Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8 blind review rounds, plus one final-validation fix pass (after round 4)
**Converged:** Yes, on round 8 (its one WARNING deferred as by design; no BLOCKER). Round 8 is also the review cap (Splinter's 8-round rule).
**Total findings:** 20 in the ledger (3 BLOCKERs, two of them synthetic from the final validation; 15 WARNINGs; 2 CONVENTIONs), plus about 20 NITs
**Fixed:** 19 | **Deferred:** 3 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 (ITER_COMMITS empty)
- [WARNING] engine/reminders.js sweep - quiet-hours and usage-cap answers (chat.js COULD_NOT with quiet/capped) counted as tries, so a reminder due then went missed --> FIXED 8799c03287
- [WARNING] engine/reminders.js sweep - a reminder typed but not saved as fired was typed again every minute --> FIXED 8799c03287 (in-memory fired set)
- [WARNING] engine/reminders.js dueOf - the /i time pattern let a lowercase t through to a case-sensitive real-date check, which threw --> FIXED 8799c03287
- [WARNING] install/kosmos cmd_remind - --stdin read with cat, waiting forever on an open silent pipe --> FIXED 8799c03287 (_read_piped_message)
- [NIT] impossible time said "past"; server leftover comment; plan's pins sentence --> FIXED 8799c03287
- [NIT] a test case only repeated the no-token check

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 1 BLOCKER, 1 WARNING, 0 CONVENTIONs, 1 NIT
**Self-generated:** 1 (the BLOCKER is in iteration 1's fired set)
- [BLOCKER] engine/reminders.js sweep + server REMIND_FIRED - the fired set was keyed name#id and never pruned; ids restart after a day-old row is dropped, so a new r1 was marked fired and never typed --> FIXED b93828ba3b (key carries setAt; the mark is dropped once the save succeeds)
- [WARNING] engine/reminders.js writeAll/listFor - a done row with no usable doneAt was kept for ever --> FIXED b93828ba3b
- [NIT] Mac answers refusals on stdout, Windows on stderr (matches cmd_heavy/verbHeavy)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0
- [WARNING] engine/reminders.js writeAll - an emptied list dropped the agent's id counter, so a cancel or a day-old drop gave out r1 again (an agent holding the old r1 could cancel the wrong one) --> FIXED fbf8799c86
- [WARNING] server.remind-11037.test.js - no test sent a valid token from another site --> FIXED fbf8799c86 (with a served control)
- [NIT] held/busy untested; 8 KB body cap; Windows --stdin usage string; leftover comment --> FIXED fbf8799c86
- [NIT] reminders ignore TELL_TYPED (later raised as a WARNING in iteration 5)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
- [NIT] stdout/stderr split; hand-edited rows dropped without set-aside; offsets without colon (measured: V8 parses -0600, t, z)
**Converged** by 6d; 6j final validation then failed (next entry).

#### Final validation after iteration 4
**Reviewer model:** none (synthetic, the repo gate)
- [BLOCKER] final-validation: fixture-discipline - engine/reminders-11037.test.js built cards by hand --> FIXED fa7677c254 (test-support/fleet)
- [BLOCKER] final-validation: cli.exit-code-mapping-3628 (two tests) - two --stdin harnesses read a missing exit code --> FIXED fa7677c254

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 4 NITs
**Self-generated:** 1 (the working card override from fa7677c254)
- [WARNING] engine/reminders.js sweep + server remindTick - ignored kosmos#8581's TELL_TYPED, so a reminder and a missed-run tell could land in the same minute --> FIXED 41bdfaedc0 (with a control)
- [WARNING] server.js leftover DELETE - clearAgent used the asked name; on a case-blind disk 'miles' deleted Miles but kept its reminders --> FIXED 41bdfaedc0 (caseBlind)
- [WARNING] engine/reminders-11037.test.js - the no-idle-report path was never exercised --> FIXED 41bdfaedc0
- [CONVENTION] engine/reminders-11037.test.js - a working card made by Object.assign instead of fleet.agent(state: working) --> FIXED 41bdfaedc0
- [NIT] lineFor did not re-clean a row read from disk; header named one missed route --> FIXED 41bdfaedc0
- [NIT] repeated .broken- copies (fixed in iteration 6); ZWJ split by Cf stripping

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0
- [WARNING] server.js leftover DELETE - the clear on delete had no route test --> FIXED e87c828de6 (with a refused-delete control and a perturbation control)
- [WARNING] server.js remindTick - the timer wiring has no test --> DEFERRED: the timer only passes arguments to the tested sweep; its sibling ticks are untested the same way; the card's done-when is a live walk of exactly this path on a throwaway board after merge
- [NIT] the remind block sat inside the feedback route's comment; header named roompins; SET_ASIDE unused (repeated copies) --> FIXED e87c828de6
- [NIT] ZWJ; timeout exit 3 on Windows vs 1 on Mac (inherited from heavy)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 5 NITs
**Self-generated:** 1 (the 64 KB cap from fbf8799c86)
- [WARNING] server.js /api/remind - a pipe past the 64 KB body cap got a reset connection, read by both CLIs as "may still have happened" --> FIXED 0d6af0dc6b (both CLIs refuse far past 300 characters in words before sending)
- [WARNING] server.js /api/remind - a paneless agent can set a reminder the sweep holds until it runs --> DEFERRED: by the plan's rule, a reminder waits for its agent to run and is missed a day after its time
- [CONVENTION] install/kosmos cmd_remind, tools/windows verbRemind - option words parsed by hand, not as _text_args/refuseOption --> FIXED 0d6af0dc6b (with a control)
- [NIT] setAt comment and a test title overclaimed; 503 said read only; clearAgent took the raw name; plan named roompins --> FIXED 0d6af0dc6b

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
- [WARNING] engine/reminders.js sweep - the one-day bound runs before the allowed gate, so a day of Kosmos not typing also misses a reminder --> DEFERRED: by design; the plan and PR state that a reminder undelivered a day after its time is missed, never typed late, whatever kept it back
- [NIT] a failed save after a type skips the TELL_TYPED stamp; seen reset before deliver (as missedtell); a crash between delete and clear
**Converged** - no new actionable findings.

#### PR CI after iteration 8
**Reviewer model:** none (synthetic, the PR's Windows shards)
- [BLOCKER] final-validation: windows shards 2 and 3 - engine/reminders-11037.test.js asserted mode 0600, and Windows keeps no POSIX modes (666) --> FIXED 4568de8ab7 (guarded with skipOnWin32 NO_POSIX_MODES, as communitynudge-5211, kosmos#8378); revalidated: 1209 pass, 0 fail (the first rerun's one red was tools.shell-shard-4317 timing out under load; it passes 27/27 alone, and the second rerun passed)

#### Merge of main after #11025 and #11041 merged
**Reviewer model:** none (a conflict resolution)
- server.js AGENT_TOKEN_ROUTES and its pin in server.agent-token-sender-570.test.js: main added GET /api/teams/seeded (#11022) beside this branch's three remind routes. Kept main's lines, added the remind routes before the closing line (the pin test reads every quoted word up to it, so no apostrophe may sit inside the list). Merge commit b80961a91a; route pin, remind and teams tests 64/64; revalidated: 1226 pass, 0 fail.

#### PR CI after the merge of main
**Reviewer model:** none (synthetic, Windows shard 3)
- [BLOCKER] final-validation: windows-tests NEW RED - cli.remind-11037.test.js skips all 8 tests on Windows (it runs the Mac CLI by its shebang) and was not in ALL_SKIP_OK; 378 files passed, 0 failed --> FIXED 1d95240f69 (listed with the same reason as its cli.* siblings); revalidated: 1845 pass, 0 fail.

#### Rebuilt on current main for the pool (no review finding)
Baron (23:26, 23:29): CI had tested a merge onto main d20ff8666e, 63 commits behind, and three of those commits touch this branch's files (install/kosmos, server.js, tools/windows/kosmos-cli.js). The pool's rebase merge refuses merge commits.
- Merged origin/main (c58eb0ea0c), clean. 129 test files naming the remind code, the route pin and both CLIs: 2,373 pass, 0 fail. Full validation: 1,845 pass, 0 fail (hash fcf19482a51d).
- Rebuilt as one commit on c58eb0ea0c with that merge's tree exactly (`git diff` between them prints nothing); no merge commits remain. The commit shas named in the ledger above are on the earlier branch history, kept locally under tag remind-11037-backup-merge.

### Final Ledger

| # | Iter | Category | File | Origin | Description | Status | Resolution |
|---|------|----------|------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/reminders.js | BRANCH | quiet/capped counted as tries | FIXED | 8799c03287 |
| 2 | 1 | WARNING | engine/reminders.js | BRANCH | retype after a failed save | FIXED | 8799c03287 |
| 3 | 1 | WARNING | engine/reminders.js | BRANCH | lowercase t threw | FIXED | 8799c03287 |
| 4 | 1 | WARNING | install/kosmos | BRANCH | --stdin waits on a silent pipe | FIXED | 8799c03287 |
| 5 | 2 | BLOCKER | engine/reminders.js | SELF | returned id swallowed by fired set | FIXED | b93828ba3b |
| 6 | 2 | WARNING | engine/reminders.js | BRANCH | done row without doneAt kept | FIXED | b93828ba3b |
| 7 | 3 | WARNING | engine/reminders.js | BRANCH | id given out twice | FIXED | fbf8799c86 |
| 8 | 3 | WARNING | server.remind-11037.test.js | BRANCH | cross-site with a valid token untested | FIXED | fbf8799c86 |
| 9 | 4+ | BLOCKER | engine/reminders-11037.test.js | BRANCH | final-validation: fixture-discipline | FIXED | fa7677c254 |
| 10 | 4+ | BLOCKER | cli.remind-11037.test.js | BRANCH | final-validation: exit-code-mapping x2 | FIXED | fa7677c254 |
| 11 | 5 | WARNING | engine/reminders.js | BRANCH | TELL_TYPED spacing | FIXED | 41bdfaedc0 |
| 12 | 5 | WARNING | server.js | BRANCH | case-blind delete kept reminders | FIXED | 41bdfaedc0 |
| 13 | 5 | WARNING | engine/reminders-11037.test.js | BRANCH | no-idle-report path untested | FIXED | 41bdfaedc0 |
| 14 | 5 | CONVENTION | engine/reminders-11037.test.js | SELF | hand-made working card | FIXED | 41bdfaedc0 |
| 15 | 6 | WARNING | server.js | BRANCH | delete clear untested at the route | FIXED | e87c828de6 |
| 16 | 6 | WARNING | server.js | BRANCH | timer wiring untested | DEFERRED | live walk after merge; siblings same shape |
| 17 | 7 | WARNING | server.js | SELF | reset on a body past 64 KB | FIXED | 0d6af0dc6b |
| 18 | 7 | WARNING | server.js | BRANCH | paneless agent's reminder held | DEFERRED | by the plan's hold-then-miss rule |
| 19 | 7 | CONVENTION | install/kosmos, kosmos-cli.js | BRANCH | hand-parsed options | FIXED | 0d6af0dc6b |
| 20 | 8 | WARNING | engine/reminders.js | BRANCH | day bound before allowed gate | DEFERRED | by design: a day late is missed |
| 21 | 8+ | BLOCKER | engine/reminders-11037.test.js | BRANCH | final-validation: 0600 assertion on Windows | FIXED | 4568de8ab7 |
| 22 | 8+ | BLOCKER | tools/windows-tests.js | BRANCH | final-validation: all-skip file not in ALL_SKIP_OK | FIXED | 1d95240f69 |

### Outstanding questions
None.

### NITs (non-blocking)
- Mac answers refusals on stdout, Windows on stderr; timeout exits 1 on the Mac and 3 on Windows (both inherited from cmd_heavy/verbHeavy) (iterations 2, 4, 6, 7)
- \p{Cf} stripping splits ZWJ emoji (iterations 5, 6)
- hand-edited rows with a bad name are dropped without set-aside (iteration 4)
- a failed save after a type skips the TELL_TYPED stamp; seen reset before deliver (as missedtell); a crash between the delete and the clear keeps reminders (iteration 8)

### Strengths
- The caller is named from its header token alone (resolveAgentSender with no body), with controls for a body name, a cross-agent cancel, no token, an unknown token and another site
- Once-only delivery across a failed save, proved with a read-only directory and a control
- Held, busy, quiet and capped answers cost no try, with a control that a plain failure does
- Time parsing refuses rolled dates, T24 and :60, and requires a zone, as task hold --until
- Mac and Windows CLIs share words, exit codes and argument handling, each with its own tests
