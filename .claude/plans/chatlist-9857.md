# chatlist-9857: the iPhone's "New chat list" switch comes out

Card kosmos#9857 (Josh 12-03 9:44 PM; Splinter's call, reversible): build 84, the App Store candidate, has no "New chat
list" switch; an agent's chat always opens on the new list. The old list's code stays (see "The old list, measured"
below: the card's reason, rooms, turned out not to be it). Merge order agreed (m9376, m9377, m9378): #9845, then #9832, then this.

## Finished looks like

- Settings has no Chat section (it held only this row).
- An agent's chat opens on the new list in every Release build and on a Debug build run by hand, whatever the phone
  stored: the stored switch value (`kosmos.chat.uikitlist`) and the #9698 marker are no longer read. The stored keys are
  left alone, no migration.
- The phone no longer works out or sends the #9697 switch report (it described a switch that no longer exists). The
  board's `/api/phone/list-switch` stays, because builds 79 to 83 still send it.
- The chat-open counts keep their list field; it now always says the new list for an agent's chat. Its only reader is
  GET /api/phone/chat-open (engine/chatopens.js), the reading people and agents use to compare builds; nothing on the
  board acts on the lazy value. A Debug sample run can still post to the lazy path, which counts under its own build.
- Tests: those that only tested the switch go; source pins that named the switch are rewritten to pin its absence.
  Went: NewChatListSwitchUITests (2 checks, and its ui-sample.sh entries), the #9697 report and #9698 once-only logic
  tests, the room pins that the switch defaulted on, and the uikitListChosen storage-read logic test. Moved to the room
  view: none (they tested the switch, not the old list; rooms draw with RoomView's own LazyVStack, not ChatView's).

## The old list, measured (review round 1)

Project rooms do NOT draw with ChatView's lazy list: RoomView has its own LazyVStack. With no thread yet the chat goes
to `conversationLazy` (`if uikitList, let thread { ... } else { conversationLazy }`), but that view's no-thread branch
(its `} else {`) draws no list: "Loading the conversation", the refusal, or the computer-unreachable line, plus any send
on its way. It lasts until the first read answers (a read of an empty chat still sets a thread, so an empty chat is on the
new list). So in a Release build the lazy list is never drawn; it is drawn only in Debug sample runs. Its removal is a
separate card: move the sample UI checks to the new list and the no-thread view out of conversationLazy, then delete.

## Decided

- **Debug sample runs keep their list choice.** `KOSMOS_SAMPLE_UIKITLIST` still picks a list for a UI check, and a sample
  run (KOSMOS_SAMPLE_AGENTS=1) without it still opens the old list, as today. Rejected: moving every sample run onto the
  new list here, because 57 UI test files launch sample runs and many were written against the old list; that is a
  separate change with its own simulator walk. It is a real gap (agent chat in UI checks is mostly the old list, which
  only rooms will show), said on the card.
- Rejected: keeping the switch in a debug menu, and keeping it until after App Store approval (the card's reasons).

## Weakest premise

That nothing on the new list still needs the way back (the card's). I know of no fault only the old list avoids; the
open new-list fault is #8283 (space under the newest message).
