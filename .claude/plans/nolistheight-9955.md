# nolistheight-9955: the blank-list diagnostic does not fire on a list with no height (kosmos#9955)

## Finished looks like
A chat whose list has no height (landscape with the keyboard up: Josh's 12-04 17:28 capture read "list 814x0") never
raises the "no message on screen" diagnostic, on either list; a list with any height is checked exactly as before.

## Decision
Skip the check when the list's own height (diagViewport, the size the detector already traces as "viewport WxH") is
under 1 pt, at both arms' first look and their delayed re-check, with one trace line so a capture says why.
Rejected: a landscape layout change (capping the message box): see the card, ~100 pt total is left by the keyboard on
a 15 Pro Max, so a cap buys a sliver of one bubble at the cost of the person's own long text.
Weakest premise: that diagViewport is the list's height at the moment of the check. It is set from the list's own
GeometryReader onChange, the same value the capture printed as 814x0.

## Steps
1. BoardLogic.listHasRoom(height:) with logic tests and a control (always true fails the two no-room checks).
2. ChatView diagCheck and diagCheckUIKit: return with a trace when the list has no room; the delayed re-checks require room.
