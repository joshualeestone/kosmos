# dayline-11317: Android drops the under-box day-late line, as the board did in #10858

Addresses #11317 (follow-up to PR #11340), under Josh's #11466 ruling.

## Why

PR #11340 (merged 2026-12-18, main b3a58b2ad2) kept one line under the room's box on Android: a post held for an agent
was followed quietly by the room's reads, and if the Mac gave up after a day (`missed`) the box said
"Posted, not to everyone. This did not reach X within a day." in the words of the board's pjHeldSayNext.

#10858 (28e7369c88, PigeonPete, the same ruling applied to the board and iPhone) removed pjHeldSayNext from the board
entirely. The board now says a missed agent in one place only: under the person's own post (pjWaitingTag),
"This did not reach X within a day. Post it again if it still matters." Android already shows that line, word for word
(Rooms.missedLine, from #11340).

So main's RoomsLogicTest.theDidNotReachWordsAreThePages, which checked the page for the old under-box words, went red on
main once both landed, and Android said something under the box that the board no longer says.

The send receipt "Posted, not to everyone. " at web/index.html (pjPostSend's receipt) is a different line: Android's
under-box follower mirrored pjHeldSayNext, not the receipt. Android's receipt path is untouched.

## Done when

1. Android says nothing under the box about a held post, at the press or on any later read, including one that never
   reached its agent; the miss is said only under the post (Rooms.missedLine), as the board.
2. The page-words test checks the sentence the board now has, and the full Android unit suite is green.
3. Nothing else in the room changes: the line after a refused or unsure post, typing clearing that line, the receipt
   note, and the under-post missed line are as before.

## Design

Removed: Rooms.HeldSay, heldSay, HeldStep, heldStep, PostResult.Posted.held, Row.given and Row.waiting (only the
follower read them; `missed` and `missedNames` stay for missedLine); RoomsPoller's heldSays, followHeld and Box.stays,
with setDraft clearing the line on typing as before #11340; RoomsScreen's stays line (SpokenLine stays, other callers
use it).

Kept from #11340: a held post counts as placed and says nothing; the noteIsHeld and pageNote rules for the post's own
note; Rooms.missedLine under the post and in what TalkBack reads for the row.

## Tests

- RoomsLogicTest: a held post is Posted(null) or Posted(its own note); the note rules; `missed` is read; missedLine
  under the post only; the page's pjWaitingTag sentence, checked whole.
- RoomsPollerTest: a held post says nothing under the box, still waiting or reached; one that is missed says nothing
  under the box and the row carries `missed`.
- RoomHeldLineTest (the stays line on the real screen) is removed with the line.

## Order

This lands first so main is green; #11483 (/giphy, #11478) then merges main and pushes on top.
