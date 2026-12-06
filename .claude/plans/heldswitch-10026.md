# heldswitch-10026: the automatic-updates switch on a board that does not update its install

Card: #10026 (Renet, 2026-12-05). Slice 1 of 2: the board and the web page.

## Problem
On a board that may not update the install it runs from (#9560), the update card says "Kosmos does not update this install
from here" and the switch under it still says "New versions install themselves". The card is true, the caption is not.

## Decision
The board carries the fact. GET and PUT /api/autoupdate add `heldHere`, a sentence, when the board could install on its own
(canSelfInstall) and installOwner() is not this board. Both surfaces read that one field.

Rejected: hiding the row (the person could not see what is saved); deriving it in the page from the status's held offer (it
is there only while a newer version is out); disabling the switch (a save still works).

## Change
- engine/update.js: autoHeldHere(), AUTO_HELD_HERE.
- server.js: autoupdateAnswer() for GET and PUT.
- web/index.html: #auto-hint and #auto-held; autoPaint swaps them on a read answer, leaves them on an unread one.
- server.autoheld-10026.test.js; a held arm in docs/browser-checks/render-settings-403-2047.js; the caption pin in
  web.win32-board-copy.test.js follows the new id.

## Done when
A held Mac board's Settings, Updates shows the board's sentence in place of the caption, with the switch as saved; the
owning board, Linux and Kosmos Cloud are unchanged.

## Not in this slice
The iPhone Updates screen (ios/Kosmos/UpdatesLogic.swift, UpdatesView.swift). It waits for heldlook-9577, which edits the
same screen. The card stays open.

## Weakest premise
Whether a held board's switch reaches the owning board's setting was not confirmed; the sentence says only "no effect here",
which is true either way.
