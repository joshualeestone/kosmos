# newlistdefault-7420: the New chat list on by default (build 79)

Finished means: a phone that never touched Settings > Chat > New chat list opens every agent chat on the UIKit list
(ChatList); one that turned it off keeps the lazy list; Settings shows the switch on by default and its footer says how
to go back; and a blank on the new list produces the same kind of capture the lazy list does (once per chat open,
reported, never repaired), whose lines say which list drew the chat.

Why (kosmos#7420, 12-01): five build-78 captures from Josh (13:05 to 13:42) show the lazy list going blank on every
route into its own height estimate (2.1 to 3.1 times too long, inflated by tall replies): the keyboard's ask for the end,
the anchor by itself, a new message's keep-at-end ask, and a send (Josh 13:44: every send goes blank). The UIKit list
goes to a message by its place in the list, not by an offset computed from guessed heights; measured on the simulator
11-07, 0 blank samples in 2,490 against the lazy list's 15 of 15 box-flip runs. Josh turned the switch on at 13:46:
"I can already tell it feels less buggy". Splinter, 13:44: ship it on by default in 79, the old list behind the switch
for one build, the footer fixed, a blank capture on the new list.

- ios/Kosmos/ChatView.swift
  - uikitListChosen: a never-set key reads on (`object(forKey:) as? Bool ?? true`); an explicit off stays off.
  - diagLines: the report's lines up to its recent events, shared by both lists, now with "chat list uikit|lazy".
  - diagCheckUIKit: the new list's blank check, on the lazy list's tick (diagTick, bumped by row() when the last row
    leaves) and waits, plus blankConfirm; once per chat open (diagDone); needs rows drawn this open or the never-drew
    clock passed. It reports (announceDiag) and never moves the list.
  - conversationUIKit: the tick's onChange, the never-drew check at onAppear, scrollBox.view set from the list's scroll
    view (read only; every writer through scrollBox is in the lazy list's branch). Its stale "not here yet" comment
    corrected.
- ios/Kosmos/SettingsView.swift: the switch's default true; the footer "Turn off to go back to the earlier chat list.
  Applies to the next chat you open."
- ios/LogicTests/room/main.swift: slice 5's default checks flip to on (Settings' and ChatView's, each checked); a stored false still
  reads off.
- ios/KosmosUITests/NewChatListSwitchUITests.swift: teardown puts the switch back ON (the default); the check ends
  on, opening the UIKit list.

Unchanged on purpose: Debug sample runs (KOSMOS_SAMPLE_AGENTS=1 keeps the lazy list unless a check asks for the switch),
so CI's lazy shards still test the lazy list for people who turn it off. Project rooms (RoomView) keep their own list.

Measured on the phone before building: chat-opens for build 78 at 13:48 (lazy 23 opens, 8 blank, 18 rebuilds; uikit 3
opens, 0 blank).

Checks after 18:00 (simulator), first: the UIKit shards' classes and NewChatListSwitchUITests, plus "send in a long chat,
ten in a row" on the new list (Josh 13:44).

Weakest premise: that the simulator's clean record carries to Josh's phone (tall replies, pictures). His 78 phone with
the switch on is that measurement; chat-opens' uikit block counts it, and this branch's capture makes any blank there
visible. If the uikit block shows blanks, 79 ships with the default off.
And the instrument leans toward silence (review 1): the new list's blank check and its count read onScreen, which counts
hosted cells' onAppear, and a collection view can keep a prefetched or reused cell "appeared" while off screen. So "0
blank" on the new list is a floor, not a proof. The capture's scroll line now reads the real collection view, and Josh's
own eyes are the second signal; a blank he sees with no capture is itself a finding against this instrument.

Review 1 also added: the new list's report measures its own size and keyboard (it read 0x0 and keyboard 0 before), a
return to the same chat keeps drawn-once, the check no longer depends on endSeen, and a never-touched arm in
NewChatListSwitchUITests (KOSMOS_SAMPLE_UIKITLIST_UNSET=1, Debug only) checks the default itself on a simulator.
Not merged before the compile, the room logic suite, NewChatListSwitchUITests and the UIKit shards have passed.
