# The screen for receiving a company restore (kosmos#11288, slice 2, the screen)

**Finished looks like:** in Settings, Kosmos+, a person at a computer in a company can open "Receive a company restore", make the code, copy or read it out, and remove it. Nobody sees it yet: the route answers nothing unless `KOSMOS_ORG_RESTORE=1`.

**Change.** `web/index.html`: the block `#plus-restore` and its functions (`plusRestoreShow`, `plusRestoreMaybe`, `plusRestorePress`). Five pictures in `mobile-shots.js` (`plus-restore-*`). The left-over sentence in `engine/restorekey.js` says "code", as the button does. `engine/backupscan.js` also refuses a hand-over key's temporary file (a second guard; the first already keeps it out).

**Decided.**
- One closed line until pressed. While a code is kept, or something about it needs the person, it opens by itself.
- "Code" everywhere, never "key": the code is all the person handles.
- The code stands in four rows of four groups, to read aloud and compare.
- Removing a working code asks first and starts on Cancel. One that cannot be used goes in one press.
- A code left from a company this computer is no longer in shows on its own, outside the company view.

**Rejected:** showing the whole block to every member. Most never need it.

**Weakest premise:** that the person at this computer knows why an admin sent them here.

**Left for later:** the admin's side (slice 3), and turning the switch on when the whole restore works.
