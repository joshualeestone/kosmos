# kosmos#12087: a TalkBack swipe reaches a message that fills the whole screen (Android)

**Problem.** With both ends of a message off the screen, a TalkBack swipe onto it (right from Search, left from the message
box) leaves the focus where it was. Found on 303483ec47 during the #8046 TalkBack check.

**What happens.** Before focusing an item at a list's edge, TalkBack asks for it to be shown in full (ACTION_SHOW_ON_SCREEN).
Compose 1.7.3 works out the smallest scroll that shows it, which is 0 when both ends are off the screen, and calls the list's
ScrollBy action with it. That action always answers true. With that answer TalkBack does not move its focus.

**Change.** `Modifier.noEmptyScrolls()` on the chat's list and the project room's list: ScrollBy answers false for y = 0 and
passes every other request to the list's own action. All are vertical, so x is never used by them. Also on the two scrolling
boxes in the chat that can hold one text taller than themselves: a permission prompt's details, and unsent messages shown
before a conversation has loaded (by the source, the same fault; not tried on a device).

**Rejected.**
- Calling `animateScrollBy` ourselves: it skips the list's nested scrolling, which pull to refresh hangs on.
- Splitting a long message into several stops: changes what every TalkBack user hears, to work round an answer we can correct.
- Raising the Compose version: wider than this card, and not checked to fix it.

**Left out.** The Agents list, the project list and the emoji, text size and sign-in boxes: their rows are short. #12088 (a very tall message does not take focus by touch
far down) has another cause and its own fix. #12091: with a long message's foot showing, the first swipe left only nudges the
list; the second lands with this change, and never did without it.

**Weakest part.** TalkBack's published source has a fallback that reads as if it should focus the message after the unanswered
scroll. On the device it did not. So why TalkBack stops there is not known; that answering false cures it is measured.

**Done when.** One swipe each way lands on a screen-filling message in both lists with TalkBack on; a test for each list fails
without the change; short messages keep their stops and order; the card says what is known about the iPhone.

**Measured** (Android 15 emulator, TalkBack 15, 3 tries each way; without the change, then with it)
- Chat, message filling the screen: right from Search and left from the box, 0 of 6, then 6 of 6. A maximum-size table: the same.
- Room, post filling the screen: right from Board and left from the box, 0 of 6, then 6 of 6.
- Short messages and posts: the same stops in the same order.
- Tests: 4 pass with the change; without it 3 fail and the ordinary-scroll control passes.
- Not tried on a device: the permission details box and the unsent-messages box. Neither has its own test.
