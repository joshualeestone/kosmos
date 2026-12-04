---
pre_challenge: true
method: challenge-loop
branch: stampleft-9841
diff_hash: 8ac524b43fc72442bc0a3aa18630bbe41c6747363399108ce71a6427fdff71fe
validation: passed
subdir_audit: passed
timestamp: 2026-12-04T03:45:39Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8, reviewer models alternating (Opus rounds 1, 3, 5, 7; Sonnet rounds 2, 4, 6, 8), each blind and whole-branch against origin/wnshipped-9829 (this branch is stacked on #9840), nothing pre-cleared. diff_hash is over origin/main...HEAD, as the gate computes it, so it covers #9840 too; it is restamped when this branch is rebased onto main after #9840 merges.
**Converged:** No. The loop stopped at the fleet's 8-round cap (Splinter, 2026-10-22: past 8 only with a BLOCKER). Round 8 found 0 BLOCKER, 3 WARNING, 0 CONVENTION, 3 NIT. Its three WARNINGs share one cause and were fixed after it by a single conservative rule (below); that fix had no ninth review round. It is the least-reviewed code on the branch and is named so a reader can weigh it.
**Total findings:** 40 (2 BLOCKERs, 16 WARNINGs, 3 CONVENTIONs, 19 NITs), as listed per iteration below
**Fixed:** 37 | **Deferred:** 1 | **Kept as decided (reason recorded):** 2 | **Asked (awaiting user):** 0

### Validation
- The repo's pre-PR selection (tools/pre-pr-tests.js, chosen against main, so it includes #9840's files too) on 31874e82cd, the final code: 76 test files, 707 tests, 706 pass, 0 fail, 1 skipped; the 6 shell guards pass.
- The six What's New test files after each round: 102 of 102 at the end (tools.whats-new-pool-shipped-9829.test.js 37).
- Every fix for a BLOCKER or WARNING was mutation-checked: undoing it turns at least one test red. The mutants named in each commit (nostamp, shownin, wonly, floor, hintclause, write, since, late, hist, left, dup, early, have, scope, unread, floorword, blobarm, saidbad, tree, held, since, slots, other, dupread, dupsure, perplat, clause) were all red; one malformed mutant (a syntax error) was discarded and rewritten before its result was counted. `had` replaced by `true` in round 1 was an equivalent mutant.

### The weakest premise, named
Round 8's fix: a title that more than one of a platform's notes has is never stamped by either path (both are named for a hand stamp). It rests on there being few duplicate titles; round 8 measured none in origin/main's pool today (354 items). If duplicates become common, every one is left for a hand stamp: late, never early. What would change this: a per-note id in the pool, which would let the commit's notes be matched exactly.

### Deliberately not done (recorded on the PR)
- Round 3 WARNING: `stamp` still refuses a commit this checkout cannot read at all. Fetching it and stamping gives every note its right stamp; stamping without the commit is a guess about public release notes.

#### Iteration 1 (Opus)
- [BLOCKER] stamp returned 3 before writePool when a note was set, so the shown-note stamps it claimed were never written. FIXED (stamp writes what it stamps).
- [WARNING] the shown-note loop could stamp a note written after the release (a hand mark or `shown --from`). FIXED (since at or before the version, as notesFor).
- [WARNING] `&& !st.note` dropped the one-release-late warning in the new case. FIXED (reverted; reworded in round 2).
- [WARNING] no tests for from-history with a prefix, sync end to end with a floor, or stamp reading the file back. FIXED (three tests).
- [NIT] usage line said `--ref=<full commit>`. FIXED.
- [NIT] success message did not name the full sha a prefix became. FIXED.

#### Iteration 2 (Sonnet)
- [WARNING] the shown-notes clause keyed on the floor, not on what was stamped. FIXED (revisited in rounds 3, 7 and 8).
- [WARNING] the readable path matched carried notes by title, so a same-titled later note was stamped early. FIXED (since filter; superseded in rounds 6 to 8).
- [NIT] "Notes that version carried" said of notes stamped because shown. FIXED (separate wording).
- [NIT] two parentheticals ran together in the exit-3 message. FIXED.
- [NIT] a test's name claimed coverage it did not have. FIXED (renamed).

#### Iteration 3 (Opus)
- [WARNING] the "shown earlier" branch took a shownIn older than the note's since: an early stamp. FIXED.
- [WARNING] the new stamping covers only a readable commit with no pool; an unfetchable commit still refuses in `stamp`. KEPT as decided (see above).
- [CONVENTION] header still said `--ref` is a full sha. FIXED.
- [NIT] the shown clause counted every release's shown notes, not this one's. FIXED.
- [NIT] exit 3 with stamps written was undocumented, and "fetch that commit" was said of a commit already here. FIXED (header; cause-specific message).
- [NIT] a comment sat above the wrong function. FIXED.

#### Iteration 4 (Sonnet)
- [BLOCKER] stamp stopped writing a floor or earlier stamps when nothing was stamped with the release (a regression from round 1's fix). FIXED (writes whenever there is no note, as before).
- [WARNING] the reason given for an unreadable pool was wrong in four cases. FIXED (probe says fetch, no file, or unreadable).

#### Iteration 5 (Opus)
- [WARNING] with a floor, "read as older than they are" was the opposite of what happens. FIXED (wording by floor).
- [WARNING] the probe dropped GIT_TERMINAL_PROMPT=0 and could lazy-fetch. FIXED (no prompt; GIT_NO_LAZY_FETCH).
- [CONVENTION] stampShipped's header contradicted the code. FIXED.
- [NIT] a refusal after a prefix expanded did not say what it became. FIXED.
- [NIT] the blob-missing fetch arm had no test. FIXED (partial-clone test).
- [NIT] the two-promotes warning undercounted. FIXED (reworded).

#### Iteration 6 (Sonnet)
- [WARNING] a treeless clone was reported as having no pool file. FIXED (a failed ls-tree means fetch).
- [WARNING] a held note sharing a carried title was stamped early. FIXED (notesFor's rule per item; superseded in round 8).
- [CONVENTION] "The stamps above" pointed at nothing above. FIXED.
- [NIT] the "never fetches" test cannot fail on that claim. FIXED (test renamed; comment softened in round 7).
- [NIT] other git failures read as an unparseable file. FIXED ("could not be read or parsed").

#### Iteration 7 (Opus)
- [WARNING] a same-titled note merged after the cut can have since equal to the release, so the since filter missed it. FIXED (a per-title count; replaced in round 8).
- [NIT] "Its other notes" when none was stamped. FIXED.
- [NIT] the no-lazy-fetch claim is pinned by nothing. KEPT (comment softened; a reachable-remote partial-clone test would need a server; the probe's role is advisory wording only).
- [NIT] the shown clause counted notes this release could never stamp. FIXED (clause stands down; reworked in round 8).

#### Iteration 8 (Sonnet)
- [WARNING] the unreadable path stamped both of two same-titled shown notes (markShown marks by title). FIXED after the round (duplicate titles never stamped, named).
- [WARNING] a held carried twin freed its count for a later note. FIXED after the round (same rule; no count).
- [WARNING] the per-title count relied on pool order, which is a convention only. FIXED after the round (same rule; order no longer matters).
- [NIT] three different version patterns (VERSION_RE, an inline regex, parseVersion). DEFERRED (follow-up: use parseVersion in both places; no real since differs today).
- [NIT] the clause flag was always true. FIXED (true unless a shown note waits for a hand stamp).
- [NIT] tests for duplicates in the unreadable path, a held twin, and order inversion. FIXED (duplicates and the held twin tested; order no longer matters).

Kept: round 3's unfetchable commit and round 7's no-fetch pin. Deferred: round 8's version patterns (a follow-up card).
