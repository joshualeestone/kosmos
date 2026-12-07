---
pre_challenge: true
method: challenge-loop
branch: sayfirst-10149
diff_hash: aa9c57157726c684b9181fbef9a5cbfd307236e82c37935df21a0dbacfcf720a
validation: local (pre-pull-request run on the fleet Mac after the rebase onto main with #10168, 12-06 03:32 CST at 66c6e4ba36: 194 test files, 3,082 tests, 0 fail, 56 skipped; before the rebase: 78 related post test files one by one, 1,108 pass; 31 of 31 mutations red)
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-06T09:32:57Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3
**Converged:** Yes, on the rule this fleet uses: round 3 raised no BLOCKER. Its three WARNINGs were fixed or decided and pinned by tests afterwards, and those fixes were not put to a fourth reviewer (the account's usage is short tonight; said plainly so nobody reads round 3 as covering them). What covers them instead: a test with a control for each, and the mutation run, 31 of 31 red.
**Total actionable findings:** 2 BLOCKERs, 11 WARNINGs (plus NITs)
**Fixed:** 2 BLOCKERs, 9 WARNINGs | **Decided and recorded:** 2 WARNINGs | **Asked:** 0

Both blockers were a check that was not side-effect free. After the first, the design changed: the hold is decided inside the send, in one request, and the command no longer asks first or guesses from the words.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 6 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 (a redundant line with no test, removed before the round)
- [BLOCKER] a check could start the room's one-hour pause (the pause look latches) --> FIXED (read-only looks; the hold returns before the pause is looked at)
- [WARNING] a refused check wrote a refused row and an Add offer --> FIXED
- [WARNING] an @ or an arrow was not every post the board has a sentence for --> FIXED (no guess from the words; the board decides in the send)
- [WARNING] claim --say could win the claim and have its post held --> FIXED (it sends with --send-anyway)
- [WARNING] exit 4 stopped posts that do reach the person --> FIXED (narrowed)
- [WARNING] --check can name a member the send then refuses for the room's own limits --> DECIDED (it says "going by the names"; under Not covered)
- [WARNING] two requests for most posts --> FIXED (one request)

#### Iteration 2
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 3 (three of my own new tests were wrong about existing behaviour; the product was right each time)
- [BLOCKER] --check on a board serving another Kosmos was kept for later and replayed as a real post --> FIXED (neither CLI keeps a check; the drain drops one)
- [WARNING] a post to a name the other computer may own was held in a shared room --> FIXED (nothing held there)
- [WARNING] a post that wakes its addressee was held for another name in passing --> FIXED (held only when no one is woken, or two members share the @-word)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 4 (the first mutation run on the reworked design left four exemptions with no test that could fail; each has one now)
- [WARNING] a header to a word no member has (team, room) is now held --> DECIDED: kept, pinned by a test, measured (at most 54 of 2,175 posts in 7 days on one board)
- [WARNING] no test combined a reply with a hold --> FIXED (two, with a control)
- [WARNING] a shared @-word in an answer to a post that asked the sender was held --> FIXED (no hold applies to such an answer)
