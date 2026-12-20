# createfocus-11471: New Agent keeps the keyboard's place when it opens

Found by the 0.8.68 staging cut: render-settings-agy-3874 went red. From kosmos#11471 (PR #11555).

Finished means: pressing New Agent, or Make a Gemini agent after adding an account, puts the focus in the step that opens,
in Chromium and WebKit.

Cause: createStart shows the three-way choice once the marketplace setting is read, and gives it the focus only when the
focus is on the page body. The button that was pressed has just left the screen, and the browser still names it as focused
at that moment, so nothing is done; then the focus drops to the body and stays there. The setting read is not slow: it is
answered within milliseconds (measured on the pin, 8 runs).

Fix: a focused element that is not drawn (no client rects) counts as nowhere, as the body does. An element still on
screen keeps the focus: the person may have moved there.

Rejected: a longer wait in the check (the focus never lands, so it cannot pass); focusing every time the choice shows
(it would take the focus from somebody who moved on while a slow board answered).

Not covered: while a slow board is still answering (up to two seconds) the step is blank and the focus has nowhere to be.
Weakest premise: that no control a person can focus lacks client rects while it is on screen.
