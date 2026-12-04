# nolistheight-9955: the blank-list checks do not count a list the keyboard leaves no height (kosmos#9955)

## Finished looks like
A chat or room whose list the keyboard squeezes under 1 pt (landscape with the keyboard up: Josh's 12-04 17:28 capture
read "list 814x0, keyboard 309") raises neither the "no message on screen" diagnostic nor the blank-list ring
(#8053); once the list has height again, the chat's check runs again. A list with no height and the keyboard DOWN is
still checked, since a collapse there is a fault.

## Decision
One rule, Board.squeezedByKeyboard(listHeight:keyboardUp:), at four sites: the chat's two diagnostic arms (first look
and delayed re-check), the chat's ring, and the room's ring. The chat reads diagViewport (the size the capture prints)
and diagKeyboard; the room reads threadHeight and a keyboard flag set by will-show / will-hide.
Rejected: keying on height alone (would silence a genuine collapse); a landscape layout change (see the card: about
100 pt is left by the keyboard on a 15 Pro Max, so a cap buys a sliver of one bubble).
Weakest premise: that diagViewport / threadHeight are the list's height at the moment of the check. Each is written
by the list's own GeometryReader on every size change. The call sites themselves are not unit-tested (SwiftUI views);
the logic tests pin the rule, and the app was compiled with the change.

## Steps
1. BoardLogic.squeezedByKeyboard with logic tests and controls (no keyboard: still checked; any height: checked).
2. ChatView: both arms return with one trace line when squeezed; their re-checks require not squeezed; the ring skips
   it; a squeeze ending (Board.squeezeEnded: the list growing, or the keyboard going down, which usually comes first)
   looks again 0.6 s later if no row is on screen. The keyboard value is cleared on will-hide whether or not the chat is
   on screen, so a stale value never reads as a squeeze.
3. RoomView: roomKeyboardUp from will-show (end frame height above 0, as the chat) / will-hide; the ring skips a
   squeezed list, and so does the keyboard hold's blank look (roomBlankLook: no rebuild, no #9644 report).
4. ChatView's keyboard-settled look spends no rebuild on a squeezed list; the look after the squeeze checks it.
   The keyboard value is recorded on will-show whether or not the chat is on screen, so a keyboard already up as the
   chat appears counts.
