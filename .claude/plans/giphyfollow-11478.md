# giphyfollow-11478: the follow-ups left by #11487's review cap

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

From #11487's last review round: an ordinary send records `lastSent` in the same step as it clears the box (the room
records first, the chat clears first; neither order matters, since the box's `onChange` runs after the step), so it clears the text again if the keyboard's dictation or Writing Tools puts it back late (kosmos#7348,
`Board.refilledWithSent`). The /giphy path cleared the box without recording it, so a late refill could bring the
command back, and the next Send would replace the open preview. Both views now record it in that same step: after
`dictation.stop()`, before the box is cleared (the composer suite pins that order for /giphy).

## 4. The blank check under an open preview: kept as #11487 has it (decided, not changed)

#11487's round 10 asked whether the blank check should stand down under an open GIF preview only while the keyboard is up, so a real blank behind a preview is reported while the preview is still open. Tried here and taken back out after this branch's round 6: the keyboard is not what takes the list's height. In landscape, or at the larger text sizes, the preview (its picture alone is 180 pt) leaves the list no room for a row with the keyboard down too, so the narrower rule reported a false "did not draw properly", which a person sees.

- Call: the check stands down whenever a preview is open, and looks again when it closes (every close sets giphyWords to nil: Send, Cancel, another agent, another computer).
- Rejected: the keyboard condition (false report, above); a height floor (a row's least height changes with the text size, so any number is a guess).
- Weakest premise: that a preview stays open only briefly. A blank behind a long-open preview is reported late, when the preview closes, not missed.
- What would change it: a measured row height to compare the list's height with, which would let the check stand down only when the preview really squeezes the list.
