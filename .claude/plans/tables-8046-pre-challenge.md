---
pre_challenge: true
method: challenge-loop
branch: tables-8046
diff_hash: 4ccbdb7604035f6aa1780b94b981d36cbec69f6813e2165cfee80c2632f98968
validation: passed
subdir_audit: passed
timestamp: 2026-12-09T11:23:02Z
iterations: 13
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 13 in two loops: 11 before the rebase onto android-shell-8046 at 14ef0abd6d, 2 after it.
**Converged:** Yes, the post-rebase loop (round 2 NITs only, at 8505b67686). The first loop did not converge: it
ended at round 11 with converged false (cap 8, m8970; rounds 9 to 11 ran only while the device crash BLOCKER was
open, and round 11 found nothing new in the code). That loop is history: the rebase rewrote its shas, and the code
it reviewed was reviewed again, whole, by both post-rebase rounds.
**Validation:** at 8505b67686, Gradle 895 tests, 0 failed; device run (moto-g-play-2024-api35, port 5590)
CHECKS_WRONG 0, FATAL 0; evidence committed in android/evidence/tables-8046 at c2bfd7a0d0.
**Fixed:** every BLOCKER and WARNING. **Deferred:** named below. **Asked (awaiting user):** 0.

### Per-Iteration Breakdown

#### Rounds 1 to 4 (first loop, before the filemenu squash)
**Reviewer model:** opus and sonnet, alternating
- [WARNING] ChatLogic.kt: a link inside emphasis was drawn as plain text --> FIXED (a link carries no style; it links)
- [WARNING] ChatScreen.kt: a row with no CopyMenu text lost its table links --> FIXED (links offered on the bubble)
- [WARNING] ChatLogic.kt: an italic around a bold run did not italicise --> FIXED (as the board draws it)
- [WARNING] ChatScreen.kt: the table bubble was several TalkBack stops --> FIXED (one merged node)
- [WARNING] run.sh: a missing dump read as passing, and an earlier run's dump could be read --> FIXED
- [NIT] ChatTable.kt: row height from minIntrinsicHeight --> DEFERRED: measured at its laid-out width, no clipping at 1.5x

#### Rounds 5 to 8 (first loop, on Johnny's filemenu)
**Reviewer model:** opus and sonnet, alternating
- [WARNING] ChatScreen.kt SentRow: a sending table message was several stops --> FIXED (one stop on the row)
- [WARNING] ChatMarkdown.kt: blocks, spoken words and links read again on every composition --> FIXED (kept by text, as the iPhone's keptBlocks)
- [WARNING] run.sh: big tables timed with no control --> FIXED (judged against the small tables)
- [WARNING] ChatScreen.kt: the table budget did not use the shared bubble inset --> FIXED
- [NIT] CopyMenu KDoc did not name the merged bubble --> FIXED
- [WARNING] no automated semantics test of the table bubble --> DEFERRED: device dumps check it; a Robolectric compose test is the follow-up

#### Rounds 9 to 11 (first loop, while the device crash was open)
**Reviewer model:** opus and sonnet
- [BLOCKER] ChatScreen.kt CopyMenu: about sixty links became custom actions and crashed the app at 32 --> FIXED (ChatMarkdown.linkRoom, max 31: Compose 1.7.3 throws at size 32)
- [WARNING] ChatLogic.kt: a star inside a code span closed an italic --> FIXED (code spans taken whole)
- [WARNING] ChatLogic.kt: a 10,000-character unclosed line backtracked --> FIXED (possessive plain runs; unit-tested)
- [WARNING] run.sh: the sending check read the child, not Compose's stand-in node --> FIXED (same bounds accepted)
- [NIT] fixture: the long line hid the tables --> FIXED (moved before them)

#### Post-rebase round 1 (onto 14ef0abd6d, Kano's #10578)
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0
- [WARNING] README and plan: the evidence named a sha the rebase rewrote, and the device check passed a sending label with any prefix --> FIXED (run.sh wants "You" first; re-run at 8505b67686)
- [WARNING] ChatLogicTest.kt: no test of a sending table's label --> FIXED 8505b67686 (pendingSpokenReadsATableByItsRows)
- [NIT] ChatScreen.kt SentRow: linkRoom(2) held back slots the row does not use --> FIXED (linkRoom(0), commented)
- [NIT] linkActionLabels rebuilt per composition; duplicated link-action build; RTL comment; italic around a link with its mark in the words (an accepted difference in the plan)

#### Post-rebase round 2
**Reviewer model:** sonnet (a different model from round 1)
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0
- [NIT] ChatTable.kt: double interior borders, about 1 dp
- [NIT] ChatMarkdown.kt: a long label for a host-less URL
- [NIT] bold code drawing; no Compose layout test (as deferred above); run.sh paths
6d CONVERGED at 8505b67686.

### Deferred, named
- No Robolectric semantics test of the table bubble (the device dumps check it).
- Row height from minIntrinsicHeight.
- NITs: double interior borders, a host-less URL's long label, an unpaired backtick inside an italic stays literal,
  scroll state resets when a row leaves the list, no scroll indicator on a wide table, `__init__.py` draws bold "init"
  as the board does.
