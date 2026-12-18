# giphyfollow-11478: the two follow-ups left by #11487's review cap

Built on top of `iosgiphy-11478` (#11487). It is opened as a PR only after #11487 merges, rebased onto main.

## 1. A refused /giphy line goes away when its words are edited (fixed here)

`/giphy` with no words, or more than 50 characters, puts the computer's refusal line under the box. In the chat
(`ChatView.send`) and the room (`RoomView.send`) that line did not set `blocked`, so the box's `onChange` never
cleared it, and it stayed up after the words were corrected, until the next send. A refused Send that goes
through `sendOrSayWhy` (chat) or `postOrSayWhy` (room) sets `blocked = (text, line)`; the /giphy refusal now does too.

This is a deliberate difference from the computer, whose /giphy refusal line stays until the next send. The
iPhone follows its own rule for a refused Send (`blocked`, kosmos#7346), so this should not be changed back to
match the page.

No unit test: `blocked` is view state, and the logic suite compiles only `ComposerLogic.swift`. The rule it
follows is the one `sendOrSayWhy` and `postOrSayWhy` already use.

## 2. Shuffle after a failed Send leaves that copy on the Mac (not fixed here, decided)

The board copies the GIF into the conversation's files at Send. If the message then does not go and the person
presses Shuffle, the copy stays in the board's file store. The computer's own preview does the same.

Decided: not fixed in the iPhone. Nothing in Kosmos removes a stored file that was never sent once its upload finished:
a photo taken out of the box before Send stays too, on the computer and the phone. The store cleans up only an
upload that could not be answered (`discardStored`) and a folder with no record (`sweepOrphans`), and no route
deletes a stored file. A route only /giphy uses would fix one case of the class and leave the rest. The class is filed as
kosmos#11488. Rejected: deleting the copy from the phone (no route exists), and keeping the copy across Shuffle
(it is a different GIF).
