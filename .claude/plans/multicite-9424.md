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
