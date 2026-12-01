# sendwhat-9634: "Share what happened" becomes a one-tap send to the person's own computer (kosmos#9634)

Asked by Josh 12-01 13:43; Splinter's review and go on the card. Branch sendwhat-9634 on main 83cdbf6355. For build
79 if it can make it.

## Done when (the card's)
A tap on the sample board shows Sent and the report is in the board's list; with the board refusing, it shows the
failure and keeps the report; a test per answer; a mutant that shows the check mark early goes red.

## Agreed with Angel first (m8167 -> m8168, 13:45)
ChatView.swift: I touch only diagLine, announceDiag's spoken sentence, two @State fields beside diagReport, and new
diagAction/sendDiag after diagLine. Hers tonight (#7420, build 79): uikitListChosen (about 66-81), conversationUIKit
(about 672-780), diagCheck/diagCapture (about 1372-1480). The report's lines and wording are unchanged. Reading
GET /api/phone/chat-diags is enough for #7420; a notice to an agent can come later. Her ask, taken: the stored report
says which list drew the chat ("list": "lazy" | "uikit"), as its own field, not only in the recent events.

## Built
- engine/chatdiags.js: the newest 20 reports, each { at, id, app, ios, model?, list, rebuilt, report }. The report
  text must start with the diagnostic's heading, stay under MAX_TEXT characters (sized, with its arithmetic, in engine/chatdiags.js) and carry no control character but a line
  break. The same id twice (a retry) is kept once and answered ok. As chatshifts: what is read is checked again; a file
  that cannot be read is never overwritten.
- server.js: POST /api/phone/chat-diag (an agent token refused; the body's read limit is in the route) and GET /api/phone/chat-diags.
- BoardLogic.swift: Board.ChatDiagSend (ready, sending, sent, failed, refused: a 400, where only Share instead is offered), the words, chatDiagBody, chatDiagRequest, and
  chatDiagResult: sent only on a 200 whose body says ok true.
- ChatView.swift: the banner's button is "Send what happened"; Sending with the dots; a check mark and Sent; or the
  failure sentence with Try again (same id) and Share instead (the old share sheet). The X still closes it. The state
  belongs to the report it was sent for, so a new blank reads ready again, and an answer for an older report changes
  nothing. Same road as the shift report: client.throughMac, a little background time.

## Rejected
- Reusing /api/phone/chat-shift: its record is numbers only and checked field by field; the diagnostic is text.
- "Newest few per chat" (the card's words): keeping per chat would need a chat identifier on the board, which is an
  agent's name. Kept as the newest 20 overall instead; one report per tap per blank, and a retry is kept once.
- A notice to an agent when one arrives: Angel says reading the list is enough for #7420; a second step if wanted.

## Weakest premise
That the report text never holds a message's words. The board checks its shape, not its meaning; the guarantee is
the app's (ChatView.diagRing: numbers and event names only), unchanged here. And the route takes a post from anything
on this computer that presents no agent token (as chat-shifts does), so a report can carry text an agent then reads;
the board cannot tell a trace's event words from planted ones. The list's NOTE says so, and an agent reads a report as
a record, never as instructions. And that a phone that just went blank can
reach its computer: if not, it says so, keeps the report, and Try again or Share instead are there.

## Proven
- server.chatdiags-9634.test.js 8/8 (each answer, dropped fields, a retry kept once, the cap, an agent token refused,
  a broken file never overwritten). fixture-discipline, no-brand-refs, no-name-refs, engine.reachable: 36/36.
- ios/LogicTests run.sh 2836/2836 (each answer: sent only on 200 + ok true; no answer, 404, 400, 500, a 200 without
  ok, an unreadable body: not sent), run-room.sh 986/986 (the banner's order). A mutant that sets Sent right after
  Sending fails the room suite, 1 of 986, on "nothing marks it sent without the computer's answer" (the card's mutant).
- ios.ui-sample-* list tests 12/12 with ChatDiagSendUITests:2 added, on both lists (the lazy arm and the UIKit arm, since
  Angel needs the two lists' blanks told apart).
- ui-sample.sh --build-only (build-for-testing, the app and KosmosUITests) passed 14:29 on 9e893d2b4c; again after
  each review round that touches Swift.
- ChatDiagSendUITests (CI): KOSMOS_SAMPLE_DIAG=1 shows the banner; a Debug-only KOSMOS_SAMPLE_DIAG_ANSWER=kept|refused
  answers as a board would, since the sample board has no computer. The card's "the report is in the board's list" is
  proven on the board (server.chatdiags-9634.test.js), not through the sample board.

## Left for Angel
- ChatView diagCapture's doc comment (about line 1428, her region tonight): changed here with her go (m8185); her
  branch does not touch it.

## Not yet
- The sample-board tap (a UI check): no simulator on this Mac before 18:00. Proven only when a CI log shows
  ChatDiagSendUITests' two tests RAN (not skipped) and passed, on the lazy arm and the UIKit arm.
