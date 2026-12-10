---
pre_challenge: true
method: challenge-loop
branch: linkpreview-8046
diff_hash: 63db49e85e8611504c1da14b0639990bd6fddb069884a9b7d7675f439ddb6b6d
validation: passed (Android unit tests through kosmos heavy: 975 tests, 0 failures, gradle exit 0 at 1057c06422, the compile and test tasks run, not restored from the build cache; LinkPreviewTest 33, LinkPreviewPicturesTest 11, ChatWayThroughTest 18; judged by exit code and that run's result files. Full tools/run-tests.sh at 2e98773178, before the fix: exit 0, Node 33318 tests, 0 failures, 662 skipped, 4 shell shards green)
subdir_audit: passed (no CLAUDE.md under android/; the root CLAUDE.md is the only one in scope)
timestamp: 2026-12-10T01:39:22Z
iterations: 9
converged: false
---

## [CHALLENGE-LOOP] Summary

kosmos#8046 audit item 1, Liu Kang's slice (m9079): link previews under Android chat messages and room posts, ported
from the iPhone's kosmos#7864. Eight blind review rounds on the diff against the old shell tip 465aa69bf5, then a
rebase onto the shell tip 2304331920 (waypill, tablelinks, fileslabel, pullrefresh merged) that moved the code, so a
ninth round on the rebased total diff (Liu Kang, m9390: a further round only if the rebase moves the code, kept
inside the cap). Reviewer model alternated Opus and Sonnet; round 9 was Opus. **Not converged:** round 9 returned one
WARNING (fixed after it, unreviewed, below). Note on the hash: it is the gate's own formula (origin/main...HEAD), so
it covers the whole android-shell-8046 stack under this branch; the reviewed diff in round 9 was
origin/android-shell-8046...HEAD.

## Commit ids before and after the rebase
The rebase rewrote every id. The ones named below: e301901201 -> 3c2288ddd1 (last head reviewed before the rebase),
1ed6a24f10 -> f0fffa6d62, 5d3077b964 -> 3164f2de8a, fb92cfce30 -> a8e3532552. The pre-rebase head is kept locally as
branch lp-pre-rebase-a2e7dcfe9d.

## After round 8, before the rebase (Liu Kang read these three at m9390: no defect)
- **f0fffa6d62 (was 1ed6a24f10), the two round-8 WARNINGs, fixed:** pictures decoded at the largest power-of-two
  sample that keeps the longer side at 900 px or more, then fitted to exactly 900; a fetch whose card left the screen
  while it waited for its turn is skipped and asked again when a card is drawn, not counted as a retry.
  **This commit alone does not compile:** its block edit deleted `LinkPreview.Answer` and `pictureAnswer`, and it
  names the fetch result's pair type only implicitly. Do not bisect onto it.
- **3164f2de8a (was 5d3077b964):** the fetch result's pair type named explicitly (a compile error in the commit above).
- **a8e3532552 (was fb92cfce30):** restores `LinkPreview.Answer` and `pictureAnswer`, unchanged from the reviewed code.
  The only removed lines left from that edit are the three old sample-size lines that were meant to go.

## The rebase onto 2304331920
- 13 of 16 code commits applied unchanged (git range-diff). Three were merged by hand in ChatScreen.kt:
  236562a9c3 (the Conversation and MessageRow calls carry previews beside onPull and onOpenBoard), 241d4f907c (the
  MessageRow parameter), 22aca03f82 (the file row's card moved into fileslabel's new layout, under the words, inside
  that row's one long-press menu).
- **39a5402b26:** previews passed before files on the MessageRow call. The first run after the rebase had one red,
  ChatWayThroughTest.onOpenBoardReachesTheRow, which pins `files = files, onOpenBoard = onOpenBoard)`; the merge had
  put previews between them. Argument order only; the guard is unchanged.

## Iteration 9 (Opus, on origin/android-shell-8046...39a5402b26's parent, then checked against 39a5402b26)
- [BLOCKER] the guard order above: already fixed by 39a5402b26 (the reviewer confirmed it against that head).
- [WARNING] the newest card's picture lands after its row and grows it by up to 220dp; the follow key did not see it,
  so the end of the newest message slid under the composer. **Fixed after this round, unreviewed: 40e58c3104**
  (LinkPreview.newestPictureKept in the follow key; a reader scrolled up gets no capsule, since no new row came).
- [NIT] stated, not changed: a card back on screen in the gap before a skipped fetch is cleared waits for the next
  retry tick or scroll; retry counts not reset when a picture loads; a long press on the card opens the message menu
  in a file row and nothing in a text row (the text row matches the iPhone; the file row matches its own file cards);
  a way-through ATTACHMENT row with no named files draws no words and so no card (a gap on the base).
- Checked and correct (reviewer): file row label and actions untouched, text row order as the iPhone, way-through and
  pull-to-refresh still passed through with no base line removed, room row reading and order, EXIF matrices 5 and 7,
  the generation guard, in-flight chat fetches cancelled.

## After the PR opened: Kano's second review (#10646), fixed in 1057c06422
- [WARNING] (Kano, confirmed by Liu Kang) 40e58c3104 took the newest card from thread.rows.lastOrNull(), while
  Chat.followKey takes the last row with the Mac's time. With a time-less row last (the account line, the
  not-picked-up line) the newest card's picture never counted, so it still slid the message under the composer.
  Fixed: both use Chat.newestRow; LinkPreviewTest puts a time-less row last. No new review round (past the cap, m9401):
  Liu Kang reads the fix and Kano checks it against his finding.
- [NIT] (Liu Kang) newestPictureKept had been inserted between spoken()'s KDoc and spoken(); moved above it, same commit.

## Not reviewed by a second reader
`git diff 3c2288ddd1 HEAD` minus the rebase: f0fffa6d62, 3164f2de8a, a8e3532552 (read by Liu Kang), 39a5402b26
(argument order), 40e58c3104 (the round-9 fix), ef761cef42 (plan text), 1057c06422 (the fix to Kano's finding).

## Iterations 1 to 4 (Opus, Sonnet, Opus, Sonnet)
- Fixed: retry rules to the iPhone's (refusal settles, server error retries), hosts read as Swift reads them (an
  underscore, IPv6, user info), redraws limited to each card's own picture, room pictures not held behind a chat,
  cancellation rethrown, no refetch loop with many cards on screen, the session-not-yet retry, the store key, the
  memory signals for Android 14 and later, capped and spaced retries, the loader made testable with a fake fetch,
  the tap set inside the cleared semantics (as ChatFileCards), no wait after the last retry, regexes compiled once.
- Checked and not changed: the room key is the project id string; an empty picture settles as on the iPhone.

## Iteration 5 (Opus)
- [WARNING] an address a browser reads differently (a backslash) could name one host and open another: fixed (no card
  for a character outside RFC 3986). [WARNING] room pictures dropped on every trip to the background: fixed
  (roomPicturesKey). [WARNING] a file row with words lost its card: fixed. [WARNING] a throwing decoder retried: fixed.

## Iteration 6 (Sonnet)
- [WARNING] source tests that could slice the whole file: fixed (anchors asserted). [WARNING] out of memory in the
  decoder: fixed (settles). Stated in the plan: the known differences from the iPhone and what the JVM cannot test.

## Iteration 7 (Opus)
- [WARNING] photos drawn sideways (EXIF orientation ignored): fixed (LinkPreview.turnFor, pinned as matrices; the
  framework's ExifInterface). [WARNING] unlimited parallel downloads: fixed (three at a time). [WARNING] a comment
  contradicting the room drop: fixed.

## Iteration 8 (Sonnet, at e301901201)
- [WARNING] soft pictures from the power-of-two decode; [WARNING] fetches queued for cards already off screen. Both
  fixed after this round, unreviewed (above).
- [NIT] a Robolectric decode test for the EXIF path, the shared retry tick, BoxWithConstraints per row, tries not reset
  on success: not changed.

## Final ledger
Fixed and reviewed: 33. Fixed after round 8 and read by Liu Kang: 2 (plus the restore). Fixed after round 9,
unreviewed: 1, plus the argument-order fix after the rebase. Stated rather than changed: 12 (the 8 from round 8: the
card as its own TalkBack stop, non-RFC-3986 addresses get no card, the rooms' store dropped on a room or tab change, no
card on a file row without words, a first-showing drop, the Compose re-ask keys and the chat store's end untested on
the JVM, the EXIF decode untested on the JVM, a shared retry tick; and round 9's 4 nits).
