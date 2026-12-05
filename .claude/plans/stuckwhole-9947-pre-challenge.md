---
pre_challenge: true
method: challenge-loop
branch: stuckwhole-9947
diff_hash: 2dea5adf4beb8375f05706340da223e1e9921e68f7aa1ea7503730a4d14804c5
validation: passed
subdir_audit: passed
timestamp: 2026-12-05T00:20:06Z
iterations: 9
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 9 (8 blind reviews alternating Sonnet and Opus, the 8th over the whole branch with no plan, then one 6j final-validation fix pass)
**Converged:** Yes, with the 8-round cap: round 8 raised no BLOCKER; its new NITs are carried to the card as follow-ups.
**Total findings:** 48 (0 BLOCKERs from reviewers, 1 synthetic BLOCKER from 6j; 16 WARNINGs, 1 CONVENTION, 30 NITs)
**Fixed:** 25 | **Deferred:** 23 | **Asked (awaiting user):** 0

The full ledger, one row per finding with its outcome, is in .claude/plans/stuckwhole-9947.md under "Review ledger".

### Per-Iteration Breakdown

#### Iteration 1
- Reviewer model: sonnet
- [WARNING] FIXED: a 7-row box may be scrolled; gate is now rows > 7, with an 8-row control.
- [WARNING] FIXED: TYPED_MIN raised from 200 to 400.
- [NIT] FIXED: expired hashes kept on disk (now pruned at every save). [NIT] DEFERRED: a second try around the record call (unreachable).

#### Iteration 2
- Reviewer model: opus
- [WARNING] DEFERRED with premise recorded: a box taller than the pane (the capture reads history).
- [WARNING] FIXED: tests for the caps, eviction order, a person's words after our line, a failed save.
- [NIT] FIXED: a running board writes stale hashes. [NIT] DEFERRED x2: two writers; a future-stamped hash (both fail safe).

#### Iteration 3
- Reviewer model: sonnet
- [WARNING] DEFERRED with premise recorded: a person's recalled long message (needs an attached terminal, which is left).
- [NIT] FIXED x2: the 80-column source; the plan's count. [NIT] DEFERRED x3: export seam, require per call, load-time cap.

#### Iteration 4
- Reviewer model: opus
- [WARNING] DEFERRED x2: today's four Mortals boxes are not cleared (the 21:00 restart does); restore vs paste (the hash matches either way).
- [NIT] FIXED x2: "tmux took every chunk"; a test for the paste-succeeded condition. [NIT] DEFERRED x3.

#### Iteration 5
- Reviewer model: sonnet
- [WARNING] FIXED by measurement: Claude Code 2.1.337 does not scroll a pasted line in the box (9, 17, 34 rows).
- [WARNING] DEFERRED: store the row count (cannot tell the cases apart).
- [CONVENTION] FIXED: the premise section. [NIT] FIXED: the 399/400 boundary test. [NIT] DEFERRED: file left behind (beforeEach resets it).

#### Iteration 6
- Reviewer model: opus
- [WARNING] FIXED: the unsentdrafts MAX_TEXT comment.
- [NIT] FIXED x4: the 400 comment, an attached-terminal test, both kinds of hashed line named, the scrolled-box test's two causes.

#### Iteration 7
- Reviewer model: sonnet
- [WARNING] DEFERRED x3: other versions (premise 1), the draft row's wording (true for any text), a synchronous save (as round 4).
- [NIT] FIXED: "14 days". [NIT] DEFERRED x2. [NIT] rerun at 6j: the wider-suite count.

#### Iteration 8 (whole branch, no plan)
- Reviewer model: opus
- [WARNING] FIXED by measurement on Mortals, read only: Johnny Cage and Kano 14 rows, Raiden 13 (covered); Scorpion 6 rows plus a blank row read as 7 (not covered; slice 2 of the card). The comment now says so.
- [WARNING] DEFERRED: a synchronous save (as rounds 4 and 7).
- [NIT] FIXED: the CLAUDE.md routing row names the record. [NIT] DEFERRED to the card x5: log a failed save, a future stamp, the MAX_TEXT number, STUCK_SCROLL_ROWS as STUCK_ROWS_MAX + 1, telling a notice's sender.

#### Iteration 9 (6j final validation)
- [BLOCKER] FIXED: engine.reachable flagged the typedForTests seam as unexcused; excused with its reason.

### Validation
775 test files (every chat test, every test reading chat.js, unsentdrafts.js or CLAUDE.md, every web test, the static guards): 10571 pass, 1 fail (engine.reachable, fixed above; rerun 8 pass, 0 fail). engine/chat.stuckinput-6717.test.js with rawwrites-8718: 48 pass. Mutants M1 to M6 and M8 to M13 each red.
