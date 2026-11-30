# #9424: a combined reply shows every post it answers, on the room page and the iPhone

Card: https://github.com/joshualeestone/kosmos/issues/9424 (assigned by Splinter 14:58 CST 11-29; plan comment 7262517775).
Stacked on Angel's #9422 (reportnote-9422 at 3835b4c4ac, validated 15:2x, PR #9430): REBASE onto main once #9430 merges.

## Measured (from the code at 3835b4c4ac)
- The room JSON (server.js ~25981, the post row) carries `replyTo` and, only when there are more, `alsoAnswers`: an
  array of the OTHER message ids (server.js ~5911 writes it; de-duplicated, never replyTo itself). VERIFIED in code.
- The room page's reply header: web/index.html ~84923-84945 (`msg-replyto`, `data-jump="<replyTo>"`, the "gone",
  "could not be read just now" and "further back" arms, origOf / pjReplyWho / pjReplyGist). The DM header is a separate
  function (dmReplyHead ~45846): DMs have no alsoAnswers, so it is out of scope.
- Phone: ios/Kosmos/RoomView.swift, the reply header (find `replyTo` there); the room row's parser is in BoardRoom.swift
  or BoardLogic.swift (find `replyTo` parsing).

## Plan
- Page: after the existing header (unchanged for one answer), when alsoAnswers has ids: "Also answers N more:" then each
  one as the same kind of button (data-jump to it, aria-label "<who>: <gist>, also answered here. Go to it"); an id not
  in the loaded rows says "1 more is further back" (or unavailable), never a dead link. A screen reader hears the count.
- Phone: parse alsoAnswers on the room row; the reply header adds the same words, each tappable to jump; logic in a
  testable function; parity test vs the page's words; UI test with a sample combined reply.
- Gates: BOTH browser-check gates by hand (coarse + surface; trailer `Browser-check-surface: <file>.js ...` if a mapped
  token is touched), a browser check for the page, design shots (light/dark, desktop/phone), iOS typecheck + the UI test.

## Review round 1 (19:07 CST), and what changed
- MAJOR, phone: the bubble is one accessibility element, so the also-buttons were unreachable for VoiceOver. Now each
  loaded post is its own action ("Go to <name>'s post, also answered here") and is read as words in the post.
- MAJOR, UI test: it queried elements inside that merged bubble, and its control only checked absence. Now it reads
  the post's label as VoiceOver does, and the control finds the same post positively and checks the line is absent.
- NIT: the loaded rows are found once per bubble. NIT: `.msg-alsoans` loses its extra fade (contrast).
- MINOR, decided: "N more not shown here" is ONE wording for every reason a post is not loaded, where the first
  header has four (could not be read just now, further back, may be in the archive, unavailable). Kept: it is true in
  all four, never claims a post is gone, and is never a dead link; the first header stays the precise one.

## Review round 2 (19:17 CST): no BLOCKER, no MAJOR (converged)
Its three MINORs fixed: each extra post's VoiceOver action carries the gist (two posts by one sender differ) and says
"your post" for the person's own; a post whose only loaded answers are the others gets the do-nothing default
(ReplyJumpDefault's preview arm), so a double-tap cannot hit an also-button by position. NITs kept: "Also answers"
without a colon when none is loaded matches the page (pinned); `em` vs `rem` on .msg-alsoans is harmless.

## PR CI, first run (19:5x CST): red on my code, fixed
- iOS build: RoomView.swift:1795 "unable to type-check this expression in reasonable time", the action label round 2's
  fix had joined with `+`. CI compiles with Swift 6.3.3, this Mac with 6.4, which accepts it even under a 5 ms warning
  limit: a local typecheck (or slow-expression check) CANNOT reproduce it, so the earlier "no slow expression" was only
  ever about 6.4. The words are now Board.alsoJumpAction / alsoJumpLabel, pinned in the room suite (976/976).
- windows shard 1: #9427 (open, sendertoken concurrency), not this branch.

## Review round 3 (20:37 CST, at 1254c11486): 0 BLOCKER, 1 MAJOR, 3 MINOR, 2 NIT, all fixed
- MAJOR, page: Read aloud (speechTextOfRow) and Copy's fallback kept the new "Also answers:" line as message words.
  Both strip `.msg-alsoans`; the browser check compares what is spoken with a plain reply's, web.voice-4409 pins it.
- MINOR: "Open chat" is kept where only the others are loaded. MINOR: the VoiceOver wiring is pinned from source in the
  room suite. MINOR: the check covers the extra button's label, the jump handler's selector and the none-loaded arm.
- NIT: the UI test names Eli's words; the proof is redone after the final validation. `alsoLoaded` typed and `rest` split (type-check insurance).

## Review round 4 (21:10 CST, at 4927fed524): 0 BLOCKER, 0 MAJOR (converged); 3 MINOR, 3 NIT, all fixed
- The phone says "Original message is further back" when a combined reply's first answer is on a page not read yet.
- The check covers Copy's fallback and the reply right under its first answer. VoiceOver lists the first jump first.
- The phone's id pattern ends at \z, as JavaScript's $ does.
