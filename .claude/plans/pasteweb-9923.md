# pasteweb-9923: the board page holds a phone file address on the first Send (kosmos#9923, piece 3)

## Why
A person's agent got a bare `file:///var/mobile/...` address instead of a file. Piece 1 (train 85, iPhone build 85)
holds such a message in the iPhone app's two composers. The board page opened in a phone's browser has the same two
composers and no such check.

## The call on Done when 3 (phone, board, or both)
Both senders: the iPhone app (piece 1) and the board page (this change) hold the message on the first Send with a line
saying it is a place on the phone, not the file. No marking in the history: after the holds, a phone address goes
out only if the person presses Send twice on the same words, on purpose (a quoted crash report), and the page never
draws a `file://` address as a file (it is plain text).
Rejected: a note under past messages. It changes the shared message renderer for a case the holds already stop, and
it would also mark the deliberate quotes.
Weakest premise: that the report came through one of these two composers. The share sheet and drag routes are
piece 2 (an iOS 26.x simulator run).

## Change
- web/index.html: `holdsPhoneFileAddress` (the iPhone app's pattern: the scheme in any case, `/private` optional, the
  path as iOS writes it; no lookbehind, because iOS 16.0 to 16.3 cannot parse one and the whole script would stop) and
  `phoneFileHold(key, text, el, line)`. The first press shows the line; a second press on the same words within two
  minutes (`PHONE_FILE_ARM_MS`), for the same box and recipient, sends them; a send or an edit re-arms it. The same line
  shown again is not re-announced by every box (a timer that re-wrote it could land after the send); the room and
  the thread announce through their own helpers.
- Six boxes, each held after its own refusals and before its first state change:
  - `sendTalk` (`talk:<agent>`) and `pjPostSend` (`room:<project>`): these have the + button, so the line says "+ button";
  - `pjSend` (`thread:<project>:<picked agent>`), `sendTerm` (`term:<agent>`), `tkSayPost` (`task:<project>#<n>`) and
    `asbSend` on its guide-agent path (`asb:<agent>`): no + button, so `PHONE_FILE_LINE_ELSEWHERE` points to the chat
    or the room.
- Left out, on purpose: Retry on a sent bubble (the words already went once); the hosted setup assistant (no agent);
  the New task dialog and an agent's instructions (forms written on purpose, not a pasted message). If a report shows
  an address coming through New task, hold it there too.
- Tests: web.pastefile-9923.test.js (pattern with controls, hold state, arm life, wording, every call site's place, no
  lookbehind on the page); web.term-compose-967.test.js runs sendTerm with the real hold (no POST on the first press,
  one on the second, a control); the two task harnesses get a stand-in.
