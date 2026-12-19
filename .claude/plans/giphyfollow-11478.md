# giphyfollow-11478: the two follow-ups left by #11487's review cap

Built on top of `iosgiphy-11478` (#11487). It is opened as a PR only after #11487 merges, rebased onto main.

## 1. A refused /giphy line goes away when its words are edited (fixed here)

`/giphy` with no words, or more than 50 characters, puts the computer's refusal line under the box. In the chat
(`ChatView.send`) and the room (`RoomView.send`) that line did not set `blocked`, so the box's `onChange` never
cleared it, and it stayed up after the words were corrected, until the next send. A refused Send that goes
through `sendOrSayWhy` (chat) or `postOrSayWhy` (room) sets `blocked = (text, line)`; the /giphy refusal now does too.

This is a deliberate difference from the computer, whose /giphy refusal line stays when the words are edited. The
iPhone follows its own rule for a refused Send (`blocked`, kosmos#7346), so this should not be changed back to
match the page.

No unit test: `blocked` is view state, and the logic suite compiles only `ComposerLogic.swift`. The rule it
follows is the one `sendOrSayWhy` and `postOrSayWhy` already use.

## 2. Shuffle after a failed Send leaves that copy on the Mac (not fixed here, decided)

The board copies the GIF into the conversation's files at Send. If the message then does not go and the person
presses Shuffle, the copy stays in the board's file store. The computer's own preview does the same.

Decided: not fixed in the iPhone. A photo the person takes out of the box before Send stays in the store too, on the
computer and the phone, and no route deletes a stored file. A route only /giphy uses would fix one case of the class and leave the rest. The class is filed as
kosmos#11488. Rejected: deleting the copy from the phone (no route exists), and keeping the copy across Shuffle
(it is a different GIF).

## 3. A keyboard that puts the /giphy command back late (fixed here)

From #11487's last review round: an ordinary send records `lastSent` before it clears the box, so the box's
`onChange` clears the text again if the keyboard's dictation or Writing Tools puts it back late (kosmos#7348,
`Board.refilledWithSent`). The /giphy path cleared the box without recording it, so a late refill could bring the
command back, and the next Send would replace the open preview. Both views now record it, at the same point a send
does: after `dictation.stop()`, before the box is cleared.

## 4. The blank check stands down only with the keyboard up (fixed here)

From #11487's round 10: its fix for the false "did not draw properly" line exempted the chat's blank check whenever a GIF preview was open. Only the keyboard and the preview together leave the list too short for a row, so with the keyboard down a real blank behind an open preview went unreported. The exemption now needs both, and a look again comes when the keyboard goes down under an open preview as well as when the preview closes.
