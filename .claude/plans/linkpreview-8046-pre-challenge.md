---
pre_challenge: true
method: challenge-loop
branch: linkpreview-8046
diff_hash: f399c0138e5e7981ce3dbda9016cddb35758c1f8051baa2977340c6c71db65ec
validation: passed (Android unit tests through kosmos heavy: 920 tests, 0 failures, gradle exit 0 at fb92cfce30, the test task run, not restored from the build cache; LinkPreviewTest 32, LinkPreviewPicturesTest 11; judged by exit code and that run's result files)
subdir_audit: passed (no CLAUDE.md under android/; the root CLAUDE.md is the only one in scope)
timestamp: 2026-12-08T14:47:33Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

kosmos#8046 audit item 1, Liu Kang's slice (m9079): link previews under Android chat messages and room posts, ported
from the iPhone's kosmos#7864. Eight blind review rounds, reviewer model alternating Opus and Sonnet, each on the
committed diff against the android-shell-8046 tip 465aa69bf5. **Not converged:** round 8 still returned two WARNINGs.
Stopped at the 8-round cap (Splinter's rule of 10-22: past 8 only while a BLOCKER is open; none was), as Liu Kang ruled
(m9092). Note on the hash: it is the gate's own formula (origin/main...HEAD), so it covers the whole android-shell-8046
stack under this branch; the reviewed diff was 465aa69bf5...HEAD.

## Not reviewed: changes after round 8 (Liu Kang reads these himself at the PR, m9092)

The last reviewed head is **e301901201**. Everything after it is unreviewed: `git diff e301901201 fb92cfce30`.

- **1ed6a24f10**, the two round-8 WARNINGs, fixed:
  - Pictures decoded at the largest power-of-two sample that keeps the longer side at 900 px or more, then fitted to
    exactly 900 (LinkPreview.sampleSize, LinkPreview.fitted; LinkPreviewCard.decodeBitmap), instead of anywhere from
    451 to 900 and soft on the card.
  - A fetch whose card left the screen while it waited for its turn is skipped and asked again when a card is drawn,
    not counted as a retry (LinkPreview.Pictures.skipped; the shown-count check after the permit in
    LinkPreviewPictures.want). The loader tests now register their card on screen first, as a drawn card does.
- **5d3077b964**: the fetch result's pair type named explicitly (a compile error in 1ed6a24f10).
- **fb92cfce30**: restores `LinkPreview.Answer` and `pictureAnswer`, unchanged from e301901201. My block edit in
  1ed6a24f10 replaced from the sample-size note through the trim rule and deleted them; the compile caught it. Checked
  with `git diff e301901201 fb92cfce30 -- .../board/LinkPreview.kt`: the only removed lines left are the three old
  sample-size lines that were meant to go.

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
Fixed and reviewed: 33. Fixed after the cap, unreviewed: 2 (plus the restore of rules a post-cap edit deleted).
Stated rather than changed: 8 (the card as its own TalkBack stop, non-RFC-3986 addresses get no card, the rooms' store
dropped on a room or tab change, no card on a file row without words, a first-showing drop, the Compose re-ask keys and
the chat store's end untested on the JVM, the EXIF decode untested on the JVM, a shared retry tick).
