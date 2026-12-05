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
- web/index.html: `PHONE_FILE_LINE`, `PHONE_FILE_WARNED`, `holdsPhoneFileAddress` (the iPhone app's pattern: the scheme
  in any case, the path as iOS writes it), `phoneFileHold(key, text, el)`. It is called in `sendTalk` after the choice
  guard and in `pjPostSend` after "Say something first", where the line is also read out (pjRoomAnnounce).
- web.pastefile-9923.test.js: the pattern with its controls, the hold state, and where both composers call it.
