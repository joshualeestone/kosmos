---
pre_challenge: true
method: challenge-loop
branch: imgsmall-10452
diff_hash: 746c0707ef6fe27031117ff36a927fb21d58e8acf3c671c6421f2021b5ce6606
validation: focused (tools/pre-pr.sh at d412b506df, 2026-12-08 00:06: PASSED, 89 test files and the gates, 0 failures; no web/ change, so no browser gate)
subdir_audit: passed (no subdir CLAUDE.md changed)
timestamp: 2026-12-08T06:04:25Z
iterations: 9
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 9
**Converged:** No. The loop stopped at the 8-round cap (Splinter's usage rule: past round 8 only an open BLOCKER
continues). Round 8 raised a BLOCKER, so round 9 ran; round 9 raised no BLOCKER, and the loop ended there with its
WARNINGs deferred below.
**Total findings:** 64 (2 BLOCKERs, 24 WARNINGs, 5 CONVENTIONs, 33 NITs)
**Fixed:** 22 actionable | **Deferred:** 7 actionable | **Asked (awaiting user):** 0

Validation is FOCUSED, not the whole suite (Splinter 11-30): tools/pre-pr.sh runs the guards and the tests the change
touches; CI runs the rest. Self-generated counts were not measured by blame; they are marked "not measured".

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** not measured
- [WARNING] engine/attachsmall.js:67 - sips -Z enlarges a small heavy image --> FIXED (8331517d3d: no copy at or under 1600 px)
- [WARNING] engine/attachsmall.js:66 - a GIF or WebP copy is one frame --> FIXED (8331517d3d: not copied; note says JPEG copy)
- [WARNING] engine/attachsmall.js:90 - upload wait unbounded by the queue --> FIXED (8331517d3d: 15 s wait, queue included)
- [WARNING] engine/attachsmall.js:76 - a crash leftover is never swept --> FIXED, later superseded (round 4)
- [CONVENTION] engine/attachsmall-10452.test.js:106 - upscale untested --> FIXED (8331517d3d)
- [NIT] smallerOf trusts the file; [NIT] wanted twice; [NIT] lazy require comment (fixed round 2)

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 6 NITs
**Self-generated:** not measured
- [WARNING] engine/attachsmall.js:87 - a PDF waited behind photos --> FIXED (d3a82a9f06: only a wanted image queues)
- [WARNING] engine/attachsmall.js:78 - decompression bomb, no memory limit --> FIXED (d3a82a9f06: pixel ceiling)
- [WARNING] server.js:25717 - copy written into a taken-back upload --> FIXED (d3a82a9f06: record.json check)
- [CONVENTION] engine/attachments.js:97 - copy names not reserved in storedAsIs --> FIXED (d3a82a9f06, control test)
- [NIT] off-Mac work (fixed); [NIT] test wait flake (fixed); [NIT] Mac test wait (fixed); [NIT] doc comment (fixed); [NIT] plan example (fixed); [NIT] source pin

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** not measured
- [WARNING] engine/attachsmall.js:55 - unread-size images skip the pixel ceiling --> FIXED (4132bbdc15: sips -g probe first)
- [WARNING] engine/attachsmall.js:84 - transparent PNG flattened --> DEFERRED: weakest premise in the plan
- [WARNING] engine/attachsmall.js:94 - missed waits are not counted --> DEFERRED: the original is always named
- [NIT] stat on the send path; [NIT] source pin; [NIT] test data size

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** not measured
- [WARNING] engine/attachsmall.js:86 - any ImageIO format named .png reaches sips --> FIXED (632dbfe69d: JPEG, PNG, HEIF by bytes only)
- [WARNING] engine/attachsmall.js:118 - leftover sweep never runs again --> FIXED (632dbfe69d: removed, comment corrected)
- [NIT] APNG (fixed); [NIT] dot name for agents (plan); [NIT] setWaitMs default (fixed); [NIT] real probe untested (fixed)

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION (a confirmation, no violation), 2 NITs
**Self-generated:** not measured
- [WARNING] engine/attachsmall.js:120 - queue backlog unbounded --> FIXED (318a28679c: MAX_QUEUED 4)
- [WARNING] engine/attachsmall.js:106 - pixel ceiling trusts the header --> FIXED (318a28679c: comment says why it holds)
- [NIT] EXIF orientation (plan); [NIT] head read twice (deferred)

#### Iteration 6
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** not measured
- [BLOCKER] engine/attachsmall-10452.test.js:41 - not in tools/node-macos-only.txt --> FIXED (a1df687e62)
- [WARNING] engine/attachsmall.js:57 - 100 MP too high --> FIXED (a1df687e62: 50 MP)
- [WARNING] engine/attachsmall.js:126 - overflow gets no copy ever --> FIXED (a1df687e62: header says so)
- [NIT] acTL by search (fixed: chunk walk); [NIT] client gone (fixed); [NIT] HEVC encoder skip (fixed); [NIT] plan contradiction (fixed); [NIT] require placement

#### Iteration 7
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 4 NITs
**Self-generated:** not measured
- [WARNING] server.js:25717 - a throw in make's sync checks fails the upload --> FIXED (63f40b4845: try, and route .catch)
- [WARNING] engine/attachsmall.js:155 - late copy not named to an early message --> DEFERRED: weakest premise in the plan
- [WARNING] engine/attachsmall.js:99 - head read up to three times --> DEFERRED: bounded, 256 KB each
- [CONVENTION] test header implied Linux runs it --> FIXED (63f40b4845)
- [NIT] chunk walk comment (fixed); [NIT] duplicate example (fixed); [NIT] crc32 Node version; [NIT] header length

#### Iteration 8
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** not measured
- [BLOCKER] engine/attachsmall.js:185 - engine.reachable.test.js red on three test seams --> FIXED (03c4b78baf: excused with reasons)
- [WARNING] engine/attachsmall.js:132 - a HEIC under 2 MB gets no copy --> FIXED (03c4b78baf: HEIF always probed)
- [WARNING] engine/attachsmall.js:162 - a HEIC's JPEG copy can be larger --> FIXED (03c4b78baf: kept for HEIF)
- [NIT] mif1 also AVIF (comment fixed); [NIT] source pin; [NIT] gone client waits

#### Iteration 9 (past the cap: round 8 left a BLOCKER open)
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** not measured
- [WARNING] engine/attachsmall.js:75 - head read twice on the route --> DEFERRED: as iteration 7
- [WARNING] engine/attachsmall.js:131 - a JPEG under 2 MB with its frame header past 256 KB is not copied --> DEFERRED: a quiet no-copy, recorded on the card
- [WARNING] engine/attachsmall.js:144 - EXIF / irot rotation not measured --> DEFERRED: weakest premise; to measure before the card is called served
- [CONVENTION] tools/node-macos-only.txt:60 - the stand-in arms do not run on Linux --> DEFERRED: a split into a Mac-only file is a follow-up; the listing follows the file's own rule
- [NIT] source pin; [NIT] pixel ceiling the only memory guard; [NIT] late-copy sentence in wireNote doc
**Stopped:** no BLOCKER open, and past the 8-round cap.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/attachsmall.js:67 | BRANCH | sips enlarges | FIXED | 8331517d3d |
| 2 | 1 | WARNING | engine/attachsmall.js:66 | BRANCH | animated formats | FIXED | 8331517d3d |
| 3 | 1 | WARNING | engine/attachsmall.js:90 | BRANCH | upload wait | FIXED | 8331517d3d |
| 4 | 1 | WARNING | engine/attachsmall.js:76 | BRANCH | crash leftover | FIXED | 632dbfe69d |
| 5 | 1 | CONVENTION | engine/attachsmall-10452.test.js:106 | BRANCH | upscale untested | FIXED | 8331517d3d |
| 6 | 2 | WARNING | engine/attachsmall.js:87 | BRANCH | PDF behind photos | FIXED | d3a82a9f06 |
| 7 | 2 | WARNING | engine/attachsmall.js:78 | BRANCH | pixel bomb | FIXED | d3a82a9f06, a1df687e62 |
| 8 | 2 | WARNING | server.js:25717 | BRANCH | taken-back upload | FIXED | d3a82a9f06 |
| 9 | 2 | CONVENTION | engine/attachments.js:97 | BRANCH | reserved names | FIXED | d3a82a9f06 |
| 10 | 3 | WARNING | engine/attachsmall.js:55 | BRANCH | unread size | FIXED | 4132bbdc15 |
| 11 | 3 | WARNING | engine/attachsmall.js:84 | BRANCH | transparency flattened | DEFERRED | weakest premise |
| 12 | 3 | WARNING | engine/attachsmall.js:94 | BRANCH | missed waits uncounted | DEFERRED | original always named |
| 13 | 4 | WARNING | engine/attachsmall.js:86 | BRANCH | ImageIO formats | FIXED | 632dbfe69d |
| 14 | 4 | WARNING | engine/attachsmall.js:118 | BRANCH | sweep comment | FIXED | 632dbfe69d |
| 15 | 5 | WARNING | engine/attachsmall.js:120 | BRANCH | queue backlog | FIXED | 318a28679c |
| 16 | 5 | WARNING | engine/attachsmall.js:106 | BRANCH | header trust | FIXED | 318a28679c |
| 17 | 6 | BLOCKER | engine/attachsmall-10452.test.js:41 | BRANCH | macOS-only list | FIXED | a1df687e62 |
| 18 | 6 | WARNING | engine/attachsmall.js:57 | BRANCH | 100 MP ceiling | FIXED | a1df687e62 |
| 19 | 6 | WARNING | engine/attachsmall.js:126 | BRANCH | overflow wording | FIXED | a1df687e62 |
| 20 | 7 | WARNING | server.js:25717 | BRANCH | sync throw | FIXED | 63f40b4845 |
| 21 | 7 | WARNING | engine/attachsmall.js:155 | BRANCH | late copy | DEFERRED | weakest premise |
| 22 | 7 | WARNING | engine/attachsmall.js:99 | BRANCH | head reads | DEFERRED | bounded |
| 23 | 7 | CONVENTION | engine/attachsmall-10452.test.js:3 | BRANCH | header coverage claim | FIXED | 63f40b4845 |
| 24 | 8 | BLOCKER | engine/attachsmall.js:185 | BRANCH | reachability audit | FIXED | 03c4b78baf |
| 25 | 8 | WARNING | engine/attachsmall.js:132 | BRANCH | light HEIC | FIXED | 03c4b78baf |
| 26 | 8 | WARNING | engine/attachsmall.js:162 | BRANCH | HEIC copy larger | FIXED | 03c4b78baf |
| 27 | 9 | WARNING | engine/attachsmall.js:131 | BRANCH | deep JPEG header under 2 MB | DEFERRED | quiet no-copy, on the card |
| 28 | 9 | WARNING | engine/attachsmall.js:144 | BRANCH | rotation | DEFERRED | measure before served |
| 29 | 9 | CONVENTION | tools/node-macos-only.txt:60 | BRANCH | split stand-in arms | DEFERRED | follow-up |

Origin is BRANCH throughout: provenance was not classified by blame during this run, and BRANCH is the fail-safe value.

### Outstanding questions (ASKED, still unresolved when the run ended)
- None.

### NITs (non-blocking, across all iterations)
- The route pin matches exact source text (iterations 2, 3, 8, 9); it says why
- The head is read more than once per image (iterations 1, 5, 7, 9)
- A client that left still waits out the copy (iteration 8)
- The copy is a dot name; some agent tools hide dotfiles in a folder listing, the note names it in full (iteration 4)

### Strengths (across all iterations)
- A person's bytes are never decoded in the board's process: only sips, with a timeout, on JPEG, PNG or HEIF by bytes
- The original is never touched; the copy is renamed into place only when it is a JPEG and its upload still exists
- The tests use real PNGs (and the real sips on a Mac), controls that can fail, and backstops so a regression fails rather than hangs
- A failed copy can never fail the upload, and anything that wants no copy is answered at once
