---
pre_challenge: true
method: challenge-loop
branch: floorpin-11094
diff_hash: 075499f5dffad7f8859e7822813a6883e78014cee1ee9f7af363ba810eade37e
validation: passed
subdir_audit: passed
timestamp: 2026-12-20T06:58:04Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No (stopped after iteration 8 by Splinter's 8-round usage rule, no BLOCKER open)
**Total findings:** 34 (1 BLOCKER, 14 WARNINGs, 0 CONVENTIONs, 19 NITs)
**Fixed:** 14 | **Deferred:** 1 | **Asked (awaiting user):** 0
**Final validation:** fe76d93f63, 4,935 tests, 4,929 pass, 0 fail, 6 skipped; this card's browser check 186 pass in Chromium and WebKit

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above (no loop commit existed yet)
- [WARNING] web/index.html:95517 - the room's own pins around a send do not record the pin --> FIXED (4314f97ad0)
- [WARNING] web/index.html:49362 - the first scroll event consumes the record --> DEFERRED then: a second event needs the box to have moved again, by a new pin (records) or by the reader. Raised again in iteration 3 with a case that is real, and fixed there (acb25995ce)

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html:49355 - with scroll anchoring on, a picture above the view changes the scroll number and the pin is not recognised --> FIXED (f5a3bc052b: the message starting in view is recorded too). The suggested `>=` was measured and rejected: it drags back a reader who scrolls up
- [WARNING] web/index.html:49257 - a repaint landing in the same moment strands the reader (setThread, paintThreadInto) --> FIXED (f5a3bc052b)
- [WARNING] web/index.html:91816 - the room archive uses this hold and its pin is not recorded; the plan said otherwise --> FIXED (f5a3bc052b, plan corrected)

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 2 of the above
- [WARNING] web/index.html:49423 - the record's lifetime depends on numbers being equal --> FIXED (acb25995ce) in the other direction from the one suggested: recorded afresh at each look, because clearing it left a picture growing after the pin's event, with a repaint, stranding the reader (measured on f5a3bc052b)
- [WARNING] web/index.html:91834 - nothing exercises the archive's pictures --> FIXED (acb25995ce: the browser check opens it; the old page leaves the reader 856 to 2,590 px above)

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs, and 1 BLOCKER from validation
**Self-generated:** 1 of the above
- [BLOCKER] validation: the browser-check surface gate (#2518) asked about render-unread-edge-3743 (data-mid) --> FIXED (44addf8902: that check run on this code, 72 rows pass, reason recorded as a trailer)
- [WARNING] web/index.html:49424 - a slow scroll up in steps under a pixel moved the record along and the reader was pulled back; a regression of iteration 3's fix --> FIXED (10e46a6aac; reproduced in Chromium at 2x before and after)
- [WARNING] web.picture-hold-11094.test.js:276 - no control could catch that --> FIXED (10e46a6aac: an arm that fails on the commit before)

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
**Duplicates of prior findings:** 1 (web/index.html:49419, a stale record in another conversation: iteration 3's concern. Traced again: an agent switch goes to the newest message and records, closing the archive clears the record first)
- [WARNING] web/index.html:49356 - cost of the new work at every scroll event --> DEFERRED, measured: 300 messages, 100 scroll events, 101 sweeps of the rows against 100 on the old page, 100 against 99 on the way down. Extra work only within 4 px of the end, two sweeps an event

#### Iteration 6
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 recorded (the cited line number is past the end of the file, so it cannot be looked up)
- [WARNING] web.picture-hold-11094.test.js:392 - the guard lets a pin close by stand in for a missing record --> FIXED (9829ce33e1: each of the ten recording calls deleted in turn turns it red)

#### Iteration 7
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
**Duplicates of prior findings:** 2 (web/index.html:49368, cost per scroll event: iteration 5's measured deferral; the guard test being a source pattern: iteration 6's, whose fix does what its title says)
- [WARNING] web/index.html:91842 - an archive that arrives while the room is hidden is not at its newest message when shown --> FIXED (abc913c687). Its new check also found WebKit holding a lower message than the one recorded, 856 px off, so everything on screen is recorded now

#### Iteration 8
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 1 NIT
**Self-generated:** 0 of the above
- [WARNING] web/index.html:95457 - the room's poll measures the gap by itself and undoes the pin paintRoom just made --> FIXED (fe76d93f63: the question is asked in one place, threadAtBottom, and a test counts the places that measure; that test fails on abc913c687)
- [WARNING] docs/browser-checks/render-dm-picture-hold-11094.js:163 - the room arms skip loadRoom, so they pass while the real path fails --> FIXED (fe76d93f63: an arm through loadRoom, with a control; it fails on abc913c687 in all six engine and anchoring arms)

Stopped here, not converged: Splinter's usage rule of 2026-10-22 caps review loops at 8 rounds, past 8 only while a BLOCKER is open. None is. **The iteration 8 fixes have had no blind review**; they are covered by the tests named above, the full validation and the neighbouring browser checks.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | web/index.html:95517 | BRANCH | Pins around a send not recorded | FIXED | 4314f97ad0 |
| 2 | 1 | WARNING | web/index.html:49362 | BRANCH | First scroll event consumes the record | FIXED | acb25995ce (deferred until iteration 3 showed a real case) |
| 3 | 2 | WARNING | web/index.html:49355 | BRANCH | Anchoring changes the scroll number | FIXED | f5a3bc052b |
| 4 | 2 | WARNING | web/index.html:49257 | BRANCH | A repaint in the same moment strands the reader | FIXED | f5a3bc052b |
| 5 | 2 | WARNING | web/index.html:91816 | BRANCH | The archive's pin is not recorded | FIXED | f5a3bc052b |
| 6 | 3 | WARNING | web/index.html:49423 | SELF | The record's lifetime | FIXED | acb25995ce |
| 7 | 3 | WARNING | web/index.html:91834 | SELF | The archive's pictures untested | FIXED | acb25995ce |
| 8 | 4 | BLOCKER | validation | BRANCH | Browser-check surface gate, data-mid | FIXED | 44addf8902 |
| 9 | 4 | WARNING | web/index.html:49424 | SELF | Slow scroll pulled back | FIXED | 10e46a6aac |
| 10 | 4 | WARNING | web.picture-hold-11094.test.js:276 | BRANCH | No control for it | FIXED | 10e46a6aac |
| 11 | 5 | WARNING | web/index.html:49356 | SELF | Cost per scroll event | DEFERRED | Measured: the same as before, two row sweeps an event within 4 px of the end |
| 12 | 6 | WARNING | web.picture-hold-11094.test.js:392 | BRANCH | Guard accepts a nearby record | FIXED | 9829ce33e1 |
| 13 | 7 | WARNING | web/index.html:91842 | SELF | Archive arriving while the room is hidden | FIXED | abc913c687 |
| 14 | 8 | WARNING | web/index.html:95457 | BRANCH | The room's poll undoes the pin | FIXED | fe76d93f63 |
| 15 | 8 | WARNING | docs/browser-checks/render-dm-picture-hold-11094.js:163 | BRANCH | No arm through loadRoom | FIXED | fe76d93f63 |

### NITs (non-blocking, across all iterations)
- [NIT] web.picture-hold-11094.test.js - the pin guard reads the source, so a pin written another way (scrollTo, another expression) is not seen (iterations 1, 3). Stands; the wrong-name, Work view and nearby-record cases were closed
- [NIT] web/index.html - the pin work runs at every pin (iteration 3); pinToBottom listens to the archive's pictures (iteration 4); two writers of one flag and unguarded calls in the listener (iterations 5, 7)
- [NIT] docs/browser-checks/render-dm-picture-hold-11094.js - 343 and 686 are written out (iteration 7); the header left out two arms (iteration 6, added)
- [NIT] docs/browser-checks/README.md:583 - one very long cell (iteration 7)
- [NIT] .claude/plans/floorpin-11094.md:30 - the list of readers was short by one (iteration 8, rewritten)

### Strengths (across all iterations)
- The race is made on purpose, in the conversation and the room, in two engines, anchoring on and off, with controls where the reader scrolls in the same moment (iterations 1, 2, 4, 6, 8)
- The pin is recorded two ways, with each one's failure explained and tested (iterations 2, 3, 6, 7, 8)
- A repaint that restores a place forgets the pin, so it is never mistaken for one (iterations 1, 2, 3, 4, 7, 8)
- The plan names the rejected options and its weakest premise (iterations 1, 3, 4, 7)
