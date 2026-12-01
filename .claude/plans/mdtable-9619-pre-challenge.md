---
pre_challenge: true
method: challenge-loop
branch: mdtable-9619
diff_hash: 4249db474a8df15a13b16161534097007d9f1c9944accb207378c742b5d59d34
validation: passed
subdir_audit: passed
timestamp: 2026-12-01T21:06:26Z
iterations: 9
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 9 (8 blind rounds alternating sonnet and opus, then one final whole-branch read with no plan file)
**Converged:** No. Stopped by Splinter's standing usage rule (2026-10-22, restated 2026-10-26 m510, addendum 2026-10-27 m642): a review loop stops at 8 rounds unless a BLOCKER is open, warnings past 8 go to a follow-up card, and the last round is a whole-branch read with nothing marked settled. No BLOCKER was raised in any round. The final read raised one WARNING, caused by the round-8 fix; it was fixed and tested on both sides (board and iPhone) but read by no reviewer after the fix. Remaining items went to follow-up card #9639.
**Total findings:** 0 BLOCKERs, 27 WARNINGs, 7 CONVENTIONs or plan-text items, about 30 NITs
**Fixed:** 30 | **Deferred:** 9 (to #9639 or with reasons below) | **Asked (awaiting user):** 0

**Validation (measured):** iOS room logic suite 1085/1085, main logic suite 2819/2819, task page suite 1231/1231 (round 4), app build (xcodebuild, Kosmos scheme, generic iOS Simulator, no simulator booted) rc 0 at the final code, all at background priority through the queue; test:pre-pr through the queue at normal priority: 488 pass, 0 fail, 1 skipped (65 files and the gates); web.mdtable-cases-9619.test.js 4/4 against pjRich, pjBody and pjProse. Swift mutants on the parser: 4 of 4 red. Board-side mutants: 4 of 5 red, the fifth an equivalent mutant (a line with a pipe is never blank).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] test-support/mdtable-cases.json: a new case was uncommitted --> FIXED (995a795bf3)
- [WARNING] ios/Kosmos/BoardLogic.swift: blank lines beside a table added spacing --> FIXED (995a795bf3)
- [WARNING] ios/Kosmos/ChatView.swift: every message parsed on every render --> FIXED (995a795bf3, no-pipe fast path)
- [WARNING] ios/Kosmos/ChatView.swift: links in table cells unreachable by VoiceOver --> FIXED differently: the real defect was the chat bubble's label reading a table pipe by pipe (Board.messageSpoken) (995a795bf3)
- [NIT] BoardLogic.swift trim not JS trim() --> FIXED; [NIT] doubled outer border --> FIXED; [NIT] combining mark after a pipe --> DEFERRED (documented at the parser); [NIT] weak substring checks --> partly FIXED (stronger source check)

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 5 WARNINGs, 0 CONVENTIONs, 6 NITs
**Self-generated:** 0 of the above
- [WARNING] BoardLogic.swift: a room post follows pjBody, which reads an unclosed fence differently --> FIXED (e650a3da00, messageBlocks(room:), room_tables in the shared cases, run against pjBody)
- [WARNING] ChatView.swift: room table cells' links unreachable by VoiceOver --> FIXED (e650a3da00)
- [WARNING] ChatView.swift: pending bubble read a table pipe by pipe --> FIXED (e650a3da00)
- [WARNING] ChatView.swift: a horizontal ScrollView stretched every table bubble --> FIXED (e650a3da00, FitWidth); its width is still only reasoned, see Deferred
- [WARNING] room/main.swift: no test failed if BubbleText stopped using MessageBody --> FIXED (e650a3da00)
- NITs: comment naming only pjRich --> FIXED; U+0085 trim --> FIXED; CRLF split by Character --> FIXED (split by code point); empty header read as an empty item --> FIXED; inner cell lines 1 pt --> DEFERRED (cosmetic); parse per body evaluation --> DEFERRED (round 7 fixed most of it)

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 1 CONVENTION, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] BoardLogic.swift: a room table's rows swallowed a fence opener with a pipe --> FIXED (626ffed871)
- [WARNING] ChatFiles.swift, ChatChoices.swift still drew raw pipes --> FIXED (626ffed871)
- [WARNING] ChatView.swift: FitWidth's width unmeasured --> DEFERRED to the CI shots (#9639 item 3)
- [WARNING] ChatView.swift: TableCellsLayout measured every cell twice, no cache --> FIXED (626ffed871)
- [CONVENTION] plan archaeology (superseded layout item) --> FIXED (626ffed871)
- NITs: pending room post parsed as chat --> FIXED; others duplicates

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 6 NITs
**Self-generated:** 0 of the above
- [WARNING] BoardLogic.swift filesRowSpoken read a table pipe by pipe --> FIXED (b93f1e53c2)
- [WARNING] ChatView.swift: a room table's cells did not mark mentions --> FIXED (b93f1e53c2)
- [WARNING] TaskPageView.swift: a task's detail still drew raw pipes --> FIXED (b93f1e53c2)
- NITs: dead BubbleText.formatted --> FIXED; TableAlign.none --> FIXED (.unset); fixed 200 pt cap --> FIXED (@ScaledMetric); empty cells read --> FIXED; plan file name --> FIXED; sideways bounce --> DEFERRED (needs iOS 16.4, the app targets 16.0)

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING (new), 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 2 (FitWidth width; per-render cost)
- [WARNING] plan claimed a header trait that does not exist --> FIXED (7678a01a4f)
- [WARNING] large tables could be slow --> DEFERRED with reason: bounded by the 10,000-character message limit; the board does not cap tables either; measured by #9639 item 1

#### Iteration 6
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] VoiceOver read cells as typed Markdown --> FIXED (4fc0fd3e46, Board.cellSpoken)
- [WARNING] sideways drag vs the bubble's long press unmeasured --> DEFERRED to the CI or by-hand check (#9639 item 3)
- NITs: four stale doc lines --> FIXED; bare FitWidth { } form --> no change (it compiled in the app builds)

#### Iteration 7
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs (new), 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 2 (FitWidth width; layout drawn only in CI)
- [WARNING] each cell read three times per draw --> FIXED (6c0ddafe11, one reading per cell)
- [WARNING] layout placement trusted a possibly stale cache --> FIXED (6c0ddafe11, guards)
- [NIT] \r stripped on the last line too --> FIXED (6c0ddafe11)

#### Iteration 8
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING (new), 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 1 (the app build at HEAD: it had run; plan wording made explicit)
- [WARNING] a room post's last fence closed with \r and no final \n stayed open on the iPhone --> FIXED (69d24ac63e)
- NITs: unused room parameter --> FIXED; second parse for the chat label --> DEFERRED (#9639 item 1); cache after a live text-size change --> DEFERRED (#9639 item 2)

#### Iteration 9 (final whole-branch read, no plan file)
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING (new), 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the round-8 fix)
**Duplicates of prior findings:** 1 (FitWidth width)
- [WARNING] BoardLogic.swift: a room line ending \r\r closed a fence (my round-8 fix) --> FIXED (69d24ac63e: room fences read on lines split at \n alone, as pjBody does; a shared case both sides check). Not re-read by a reviewer after the fix (the stop rule above).

### Final Ledger (deferred items)

| # | Iter | Category | File | Origin | Description | Status | Resolution |
|---|------|----------|------|--------|-------------|--------|------------|
| 1 | 3, 5, 7, 9 | WARNING | ios/Kosmos/ChatView.swift (FitWidth) | BRANCH | width rests on ScrollView's unspecified size | DEFERRED | CI shots, #9639 item 3 |
| 2 | 6 | WARNING | ios/Kosmos/ChatView.swift | BRANCH | a drag on a cell vs the long press | DEFERRED | CI or by hand, #9639 item 3 |
| 3 | 5, 8 | WARNING | ChatView.swift / BoardLogic.swift | BRANCH | second parse for the chat label; large tables | DEFERRED | bounded by the 10,000-character limit; #9639 item 1 |
| 4 | 8 | NIT | ChatView.swift (TableCellsLayout) | BRANCH | cache after a live text-size change | DEFERRED | #9639 item 2 |
| 5 | 1 | NIT | BoardLogic.swift | BRANCH | extending code points after a delimiter | DEFERRED | documented at the parser; #9639 item 4 |
| 6 | 2 | NIT | ChatView.swift | BRANCH | inner cell lines 1 pt | DEFERRED | cosmetic |
| 7 | 4 | NIT | ChatView.swift | BRANCH | sideways bounce on a table that fits | DEFERRED | needs iOS 16.4; app targets 16.0 |

### Outstanding questions (ASKED)
None.

### Strengths (across all iterations)
- One shared cases file (24 cases) run against the board's real pjRich, pjBody and pjProse and against the Swift parser in chat and room modes, with controls (no table, two tables, a case where a room and a chat differ).
- A message with no table returns as the one piece it was and draws and is spoken exactly as before.
- TableCellsLayout never reads the offered width: a row's height depends only on its cells and the text size (Angel's requirement for #7420).
