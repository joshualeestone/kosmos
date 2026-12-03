---
pre_challenge: true
method: challenge-loop
branch: replysent-9810
diff_hash: 9421a89a880e60995e40e8c9219e3db1e37d568b3a25fb3474a1264a1238e2fd
validation: passed
subdir_audit: passed
timestamp: 2026-12-03T18:42:45Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped at the 8-round review cap (Splinter's usage rule, 2026-10-22: past 8 only with a BLOCKER).
No round after round 3 found a BLOCKER. Round 8's two WARNINGs were fixed in acf4d44778 and measured by tests (one of them
mutation-proven) instead of a ninth round.
**Total findings:** 53 (2 BLOCKERs, 21 WARNINGs, 4 CONVENTIONs, 26 NITs)
**Fixed:** 43 | **Deferred:** 8 | **No change (checked, not a defect):** 2 | **Asked (awaiting user):** 0

### Validation
- Local wide set on acf4d44778, the final tree, clean: the 260 test files that touch either CLI, the inbox route, the
  nudges or the DM store. 3806 tests, 3764 pass, 0 fail, 42 skipped (Windows-only arms).
- Mutation checks: removing the Prompter's slot spend fails 2 of 3 in engine/agentnudge-owed-9810.test.js; removing round
  8's forAt condition fails 1 in engine/firstreply-later-9810.test.js.
- Mortals validation: not yet run. It waits for build 82's push hold (no PR may be opened until Baron posts the reruns).

### Reviewers
Blind, given only the branch and the plan, every round the whole diff with nothing pre-cleared. Models alternated:
rounds 1, 3, 5, 7 Opus; rounds 2, 4, 6, 8 Sonnet.

### Per-Iteration Breakdown

#### Iteration 1 (Opus): 1 BLOCKER, 5 WARNING, 1 CONVENTION, 3 NIT
- [BLOCKER] the Prompter owed line ignored a declared reply channel (owedNow): FIXED
- [WARNING] reminder book in memory only, every update reminded again (persisted): FIXED
- [WARNING] a restart hello (automatic) counted as a waiting message: FIXED
- [WARNING] unreadable dm-seen said "not opened" (now unknown): FIXED
- [WARNING] first-reply brake did not stop the owed line: FIXED
- [WARNING] the later reminder never named kosmos reply-channel: FIXED
- [CONVENTION] a failed try logged every time, unlike sweepOnce: FIXED
- [NIT] --for-you clause read against the plain-hold sentence: FIXED
- [NIT] "(and N more)" counts messages that reached the agent, inbox --unanswered also lists unreached ones: on purpose: DEFERRED
- [NIT] two rules for one fact (laterOwed now on dmOwes): FIXED

#### Iteration 2 (Sonnet): 2 WARNING, 4 NIT
- [WARNING] --status and the reminder disagreed on a restart hello; status passed no pause (personOwes): FIXED
- [WARNING] shipping would remind every agent of weeks-old chatter (two-day bound): FIXED
- [NIT] plan did not state the cap: FIXED
- [NIT] book entries never pruned (30 days): FIXED
- [NIT] age quoted from the oldest message while the schedule runs from the newest: on purpose, the person has waited that long: DEFERRED
- [NIT] a one-minute-old message spent the first slot via the nudge (round 3 gate): FIXED

#### Iteration 3 (Opus): 1 BLOCKER, 2 WARNING, 5 NIT
- [BLOCKER] the nudge owed line ignored the bound and cap and put old chatter back on the schedule (laterGate): FIXED
- [WARNING] a reminder just sent was repeated inside the nudge: FIXED
- [WARNING] an older CLI on a newer board sends "--status" as reply text: the CLI ships in the same bundle as the board; round 5 added the reverse guard: DEFERRED
- [NIT] owed line ran on from the nudge sentence: FIXED
- [NIT] retry-only book entries never pruned: FIXED
- [NIT] status sentences wrong with no person message, or an unplaced one: FIXED
- [NIT] comments claimed the page and --status share one rule: FIXED
- [NIT] plain-hold sentence vs --for-you (round 7): FIXED

#### Iteration 4 (Sonnet): 2 WARNING, 2 CONVENTION, 2 NIT
- [WARNING] claimed --status and the reminder differ on an unplaced newest message: measured, dmOwes counts only placed, non-menu rows, and the pause read is the same: NO CHANGE
- [WARNING] the nudge spends a reminder slot without quoting the message: FIXED
- [CONVENTION] LATER_MAX comment stated the wrong spacing: FIXED
- [CONVENTION] status read outside a try: it is inside the route try (round 7 confirmed): NO CHANGE
- [NIT] raw ISO times beside "N minutes ago": as kosmos inbox prints: DEFERRED
- [NIT] Math.max over no times (round 8): FIXED

#### Iteration 5 (Opus): 4 WARNING, 1 CONVENTION, 2 NIT
- [WARNING] an agent that never replied got one reminder per board run: FIXED
- [WARNING] firstContact and laterOwed read "has replied" differently (closed by the never-replied branch): FIXED
- [WARNING] --status on an older board printed the inbox, exit 0: FIXED
- [WARNING] while paused, --status took Kosmos notice for the reply: FIXED
- [CONVENTION] Windows bare reply did not name --status: FIXED
- [NIT] idle nudge gave two answers for one situation (round 7 wording): FIXED
- [NIT] sweepLater alone read no brakes: FIXED

#### Iteration 6 (Sonnet): 2 WARNING, 2 NIT
- [WARNING] first contact and the later reminder for the same messages, even in one tick: FIXED
- [WARNING] status filtered Kosmos notice, the reminder did not (personOwes filters for both): FIXED
- [NIT] no later book wired: the owed line would repeat: FIXED
- [NIT] three "N ago" helpers: they agree today; one shared helper is a follow-up: DEFERRED

#### Iteration 7 (Opus): 2 WARNING, 3 NIT
- [WARNING] a first-contact delivery spent a slot for weeks-old messages: FIXED
- [WARNING] after a restart first contact followed a later reminder; Prompter could race first contact: FIXED
- [NIT] plain-hold sentence wording (pin updated): FIXED
- [NIT] "after their last message" when a newer one never reached the agent: FIXED
- [NIT] the later reminder could wait for ever on a first contact that never sends: FIXED

#### Iteration 8 (Sonnet): 2 WARNING, 5 NIT
- [WARNING] one throwing card stopped the later sweep for every card after it: FIXED
- [WARNING] any later-book entry retired first contact, even one about older messages: FIXED
- [NIT] an entry with no readable time was never pruned: FIXED
- [NIT] never-replied, one message, first contact given up: the reminder is quiet while --status says Not sent; first contact is one-time by #3226: DEFERRED
- [NIT] --for-you comment named a field openParts does not read: FIXED
- [NIT] "no message of theirs has reached you" when only an automatic line did: stated in the code: DEFERRED
- [NIT] the --for-you test checks the words; isOnHold is tested elsewhere: DEFERRED

### Final Ledger

DEFERRED:
- round 1 [NIT] "(and N more)" counts messages that reached the agent, inbox --unanswered also lists unreached ones: on purpose
- round 2 [NIT] age quoted from the oldest message while the schedule runs from the newest: on purpose, the person has waited that long
- round 3 [WARNING] an older CLI on a newer board sends "--status" as reply text: the CLI ships in the same bundle as the board; round 5 added the reverse guard
- round 4 [NIT] raw ISO times beside "N minutes ago": as kosmos inbox prints
- round 6 [NIT] three "N ago" helpers: they agree today; one shared helper is a follow-up
- round 8 [NIT] never-replied, one message, first contact given up: the reminder is quiet while --status says Not sent; first contact is one-time by #3226
- round 8 [NIT] "no message of theirs has reached you" when only an automatic line did: stated in the code
- round 8 [NIT] the --for-you test checks the words; isOnHold is tested elsewhere

NO CHANGE:
- round 4 [WARNING] claimed --status and the reminder differ on an unplaced newest message: measured, dmOwes counts only placed, non-menu rows, and the pause read is the same
- round 4 [CONVENTION] status read outside a try: it is inside the route try (round 7 confirmed)

### Strengths (across all iterations)
- One owes rule (personOwes over chat.dmOwes) for the reminder and kosmos reply --status, so they cannot disagree.
- One gate (laterGate) decides whether any sender may raise an owed reply, so the three senders cannot repeat one another.
- Every new sweep is best-effort per card; the book survives restarts and prunes itself.

### Rebase
Rebased onto main 680a33a32f on 2026-12-03 with no conflicts. The added and removed lines are byte-identical to the reviewed
diff (compared with the +/- lines only); only context and offsets moved, so diff_hash is recomputed and no review is repeated.

### Added after review (CI)
CI node 1/3 on b6fbd05135 failed fixture-discipline's "no test builds an agent card or a roster row by hand" at
engine/firstreply-later-9810.test.js:263 (`{ ...real, sessionName: 'broken-card' }`). The card is a real one from
rosterOf, renamed; the name is now set by assignment. One test line changed, no product code; the failing CI run is the
control (the old line trips the guard), fixture-discipline and the 9810 test pass locally (40 of 40). diff_hash recomputed.
