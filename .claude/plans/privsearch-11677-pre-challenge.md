---
pre_challenge: true
method: challenge-loop
branch: privsearch-11677
diff_hash: 061718f76101ed0930d1e96f238928fa6576faed0d5bdda8fe2ea603b9f703e5
validation: passed
subdir_audit: passed
timestamp: 2026-12-23T16:21:45Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped at the fleet's 8-round review cap (Splinter's standing ruling, 2026-12-04 and 2026-12-11: "at 8, only an open BLOCKER earns round 9"). Round 8 raised two wording WARNINGs and one repeat, no BLOCKER. They are listed as open work on the PR.
**Total findings:** 13 actionable (0 BLOCKERs, 13 WARNINGs), plus NITs
**Fixed:** 8 | **Deferred:** 3 | **Left open on the PR (cap):** 2 | **Asked (awaiting user):** 0

Stacked on talkstrings-11677 (PR #11747), whose own proof is `.claude/plans/talkstrings-11677-pre-challenge.md`. Reviewers saw the whole diff against origin/main and were asked to look hardest at the commits after talkstrings-11677.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/store/privacy-label.md:132 - UNSURE 5 still counted "six data types" --> FIXED (63350ed33c, count dropped)
- [WARNING] ios/store/privacy-label.md:3 - header says the answers are published; the new row is not --> FIXED (63350ed33c, "Not yet published" note)
- [NIT] row repeated "GIPHY receives them" and carried status text --> FIXED (63350ed33c); [NIT] paragraph vs linked tick --> FIXED (63350ed33c); [NIT] microphone wording; [NIT] speech string length

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/store/README.md:22 - "Five items are marked UNSURE" now wrong --> FIXED (7272fe66cb)
- [WARNING] pbxproj speech string silent on Apple's servers --> DEFERRED (same as talkstrings-11677: Apple's own dialog names its service; a short true string was chosen)
- [NIT] "Apple's test" paragraph; [NIT] wrap width; [NIT] plan wording; [NIT] compound check

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] privacy-label.md:142 - "We keep none of them" is false: a sent GIF puts its words in the message (engine/gifs.js messageText) --> FIXED (4b075cc0b2)
- [WARNING] privacy-label.md:183 - privacy policy section does not say whether the policy names GIPHY --> FIXED (4b075cc0b2; the live policy read 12-22 names GIF search and GIPHY, control word "Resend" also found)
- [NIT] "Apple counts" stated as fact --> FIXED (4b075cc0b2, "the cautious reading"); [NIT] README "open questions" --> FIXED (4b075cc0b2); [NIT] access log vs body --> FIXED (4b075cc0b2); [NIT] talkstrings plan superseded

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 new WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings (confirmed resolved):** 2 (ship-before-Josh risk: header note and pool hold; Kosmos Cloud: UNSURE 8, already with Josh)
- [NIT] "its access log keeps only the path" is wrong (it keeps IP, status, timing) --> FIXED (921f17e6d0)
- [NIT] README "not marked Settled" does not match the file --> FIXED (921f17e6d0)
- These two were factual errors in my own text, so fixed and reviewed again.

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above
- [WARNING] ios/store/README.md:22 - the new list of open items left out UNSURE 4, half open --> FIXED (ca42520244)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 1 of the above
**Duplicates of prior findings:** 1 (speech string and Apple's servers, deferred at iteration 2)
- [WARNING] ios/store/README.md:22 - list omits UNSURE 6 --> FIXED (93dea7f64e, "6 is a note with its answer given")
- [WARNING] privacy-label.md Talk bullet - Apple's own speech service is not on the label --> DEFERRED: the label covers what the developer and its partners collect; Apple's speech service runs under Apple's policy and we never receive the audio
- [CONVENTION] plan wording ("Build 95 carries it", "proposed-exception note") --> DEFERRED: both are accurate (build 95 is Splinter's 17:35 plan; the note existed on talkstrings-11677 and this branch removes it)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/store/README.md:22 - README never says App Store Connect needs the Search History row before 1.1 is submitted --> FIXED (48af18e365)
- [NIT] fileName also carries the words; [NIT] relay sha older than main (claims re-read at fa143a98b, still true); [NIT] policy claim not checkable from files

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 1 (ship-before-Josh risk)
- [WARNING] privacy-label.md:93 - "only the words reach the message box" is not true in Talk mode (they are sent) --> LEFT OPEN at the cap; named on the PR
- [WARNING] privacy-label.md UNSURE 7 - should say plainly that "linked" is a cautious choice against the row's own facts --> LEFT OPEN at the cap; named on the PR
- [CONVENTION] no proof file yet for this branch --> this file

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | ios/store/privacy-label.md:132 | BRANCH | stale "six data types" | FIXED | 63350ed33c |
| 2 | 1 | WARNING | ios/store/privacy-label.md:3 | BRANCH | header claims all published | FIXED | 63350ed33c |
| 3 | 2 | WARNING | ios/store/README.md:22 | BRANCH | stale "Five items" | FIXED | 7272fe66cb |
| 4 | 2 | WARNING | ios/Kosmos.xcodeproj/project.pbxproj:351 | BRANCH | speech string silent on Apple servers | DEFERRED | Apple's dialog names its service |
| 5 | 3 | WARNING | ios/store/privacy-label.md:142 | BRANCH | sent GIF keeps its words in the message | FIXED | 4b075cc0b2 |
| 6 | 3 | WARNING | ios/store/privacy-label.md:183 | BRANCH | policy and GIPHY unrecorded | FIXED | 4b075cc0b2 |
| 7 | 5 | WARNING | ios/store/README.md:22 | SELF | open list missed UNSURE 4 | FIXED | ca42520244 |
| 8 | 6 | WARNING | ios/store/README.md:22 | SELF | open list missed UNSURE 6 | FIXED | 93dea7f64e |
| 9 | 6 | WARNING | ios/store/privacy-label.md | BRANCH | Apple's speech service not on label | DEFERRED | Apple's own service, we receive no audio |
| 10 | 6 | CONVENTION | .claude/plans/privsearch-11677.md | BRANCH | plan wording | DEFERRED | accurate as written |
| 11 | 7 | WARNING | ios/store/README.md:22 | BRANCH | ASC update step missing | FIXED | 48af18e365 |
| 12 | 8 | WARNING | ios/store/privacy-label.md:93 | BRANCH | "message box" wrong for Talk mode | OPEN (cap) | named on the PR |
| 13 | 8 | WARNING | ios/store/privacy-label.md:143 | BRANCH | say "linked" is the cautious override | OPEN (cap) | named on the PR |

### Josh's answers round (sonnet, 12-23, after Josh 10:13)
- No blocker. WARNINGs taken: Play's Cloud tasks, project notes and agent instructions added to Other User Content; the
  widened row's "where kept" names the Cloud computer; three stale "each linked" lines (UNSURE 5, the manifest comment,
  the test comment); the privacy policy covering Cloud made a first step before entering the answers. The setup
  assistant (Play declares it) recorded as UNSURE 9 for Josh, not decided here. NITs taken: industry is not Cloud-only;
  "see UNSURE 8" pointers now say collected; README names the widened row. Test 7/7; a flipped Linked fails it.

### Outstanding questions (ASKED, still unresolved when the run ended)
None. Josh's answer to UNSURE 7 (linked or not linked) is a product decision outside the loop; Splinter asked him at 17:36 and the PR is held in the pool until he answers.

### NITs (non-blocking, across all iterations)
- The attachment file name also carries the GIF words (engine/gifs.js fileName) (iterations 5, 7)
- Relay sha 02068bb34c older than relay main; claims re-read at fa143a98b and still hold (iteration 7)
- Search History row's "Where it is kept" cell describes what is not kept (iterations 6, 8)
- README item 2 is one long line (iteration 8)
- First half of the compound composer check is implied by the second (iterations 2, 4, 6)

### Strengths (across all iterations)
- The manifest entry uses Apple's exact constants and sits in the right array; the test pairs it with the table and failed when it was missing (every iteration)
- GIF path, 50-character limit, coordinator logging and Talk-mode claims verified against the code (every iteration)
- The unpublished row is flagged at the top of the label and in the README, and the PR is held in the pool (iterations 1, 7, 8)
