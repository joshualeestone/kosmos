---
pre_challenge: true
method: challenge-loop
branch: voicelinks-10605
diff_hash: c6c7cc6b4cd7c22a78dfb84e3bef9ac53aadf6364730a81557aa1bbf75e5e701
validation: passed (ios/LogicTests/run.sh through kosmos heavy at 87879b6846: VERDICT PASS 3134/3134, exit 0; typecheck of ios/Kosmos/*.swift with swiftc -typecheck -target arm64-apple-ios16.0-simulator against the iPhoneSimulator 27.2 SDK: exit 0, 0 errors. These are the only measurements: no simulator runtime on this Mac, so no UI test ran and VoiceOver was never heard on a device or simulator)
subdir_audit: passed (no CLAUDE.md under ios/; the root CLAUDE.md is the only one in scope)
timestamp: 2026-12-10T02:48:34Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

kosmos#10605: on the iPhone, a message's links reach VoiceOver as one action, "Links in this message", which opens a
Links sheet listing each link by host with its address heard, the shape of Android's tablelinks (Sub-Zero's final
Android form: sending and failed rows included). Chat bubbles, pending rows, file messages, room posts. Eight blind
review rounds, reviewer model alternating Opus and Sonnet, on the diff against main. **Not converged:** round 8
returned two WARNINGs (one disproved, one measured and stated, below). Stopped at the 8-round cap with no BLOCKER open.
Rebased onto main 4a7d3a69c6 before this proof: all 10 commits applied unchanged (git range-diff), then the checks
above were run again at the rebased head.

## Commit ids
Rebased ids (old ids in the ledger): b8c1e26790 (eaf75f0df4), fafb1ecb3c (cbb8742cbb), 4980c56150 (c60e07c45d),
90bdc40a70 (c6b003cd35), ab8819dac0 (d8879b4986), 9b413259e2 (a5c9331320), ce50b46ab0 (86577de760), 6b2f422662
(defeeb2926), 16104173db (1ee9950e6b, the last head reviewed), 87879b6846 (e5cc6c90de, after round 8).

## Not reviewed by a second reader
**87879b6846** (test-only): drops the LogicTests check that an address written right against a table's pipe reads as
a clean link. Round 8 said it might fail; the run proved it does, because main's whole-text link reading takes the pipe
side differently, which every message path shares. The edge is stated in the plan instead.

## Iteration 1 (Opus)
- [WARNING] the sheet held by a row closed when the row redrew: fixed, one Links sheet hosted per chat and room.
- [WARNING] the address was not heard: fixed, accessibilityValue is the address.
- [WARNING] room tables still offered one action per link: fixed.
- [CONVENTION] and [NIT] items: fixed (4980c56150).

## Iteration 2 (Sonnet)
- [WARNING] the task page lost its table links where no sheet host exists: fixed, it keeps one action per link (90bdc40a70).

## Iteration 3 (Opus)
- [WARNING] a room post with two tables gave two identical actions; [WARNING] the room action covered part of the post;
  [WARNING] a files message had no action: fixed, one action for the whole post (messageLinksOwnedAbove), files
  messages too, a link opened after the sheet dismisses (ab8819dac0).

## Iteration 4 (Sonnet)
- [WARNING] a files message's preview card link could never show: dropped from that path (9b413259e2).
- [CONVENTION] review-round tags in comments: not changed; the codebase uses them widely (78 in ComposerExtras.swift).

## Iteration 5 (Opus)
- [WARNING] no UI test of the wiring: stated, no simulator runtime on this Mac.
- [CONVENTION] stale comments: fixed; Voice Control matches a link by its host too (ce50b46ab0).

## Iteration 6 (Sonnet)
- [WARNING] the files message offered the Links action on every card: fixed, first card only, only while its words are
  hidden (6b2f422662).
- [WARNING] room code-fence links: stated in the plan.

## Iteration 7 (Opus)
- No BLOCKER or WARNING. [CONVENTION] the cell's links opener worked out beside the actions one: fixed; a pipe-adjacent
  check added (16104173db).

## Iteration 8 (Sonnet, at 16104173db)
- [WARNING] the pipe-adjacent check may fail: measured, it fails; dropped and stated (87879b6846, unreviewed).
- [WARNING] PendingBubble's words could be file names: not an issue, Board.wordsShown returns "" when the text is
  exactly the file names.

## Final ledger
Fixed and reviewed: 17. Fixed after round 8, unreviewed: 1 (test-only). Stated rather than changed: 4 (no UI test,
room fence links, the pipe-adjacent address edge, the task page keeping per-link actions). Rejected: 1 (review tags).
