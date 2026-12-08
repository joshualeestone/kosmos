# kosmos#10445 label slice: "This computer" names the machine the person sits at

Josh, 12-07 22:43: in the Kosmos app on his laptop, the window was on the fleet Mac's board, and the "Your computers"
menu marked the fleet Mac "This computer" and his laptop "Not connected". The menu is drawn by the board on screen and
labels that board's own row (`c.this`), so in any window showing another computer the label names the wrong machine.

## The call
- Only the app's window knows where the person sits: it starts on its own computer's board and switches from there
  (`computersOpenWithTicket`, shared with the launch reopen of #8118). So a switch in the app adds the window's home to
  the fragment after the ticket (`#kpt=...&kfrom=<address>`): the home kept for this window, else this board's own
  address (`COMPUTERS_THIS_ADDRESS`, from its last list).
- The page takes `kfrom` out of the address with `kpt` (the existing load-time block) and, in the app only, keeps it in
  sessionStorage for this window.
- `computersRender`: when a kept home is in the list and is not this board, the home row says "This computer" (plus
  ", not connected" or ", updating" when measured) and stays a link back when it can open; the board on screen keeps
  its tick and says "Showing". Otherwise the menu reads as before. The phone menu copies these rows (pnavFill).
- A browser tab is untouched: it says nothing about where the person sits (a phone can look at the laptop's board).

## Rejected
- The board working it out: it cannot see which computer runs the window.
- A native bridge message: a Mac and a Windows release for what the page can carry itself.
- Removing "This computer" from the far row with nothing in its place: the person loses which row is theirs.

## Weakest premises
- That the window's first board in the app is the computer the person is at. True for a computer running its own
  board. An app in connect mode (no board of its own) starts on a far board and carries nothing: its menu reads as
  today. Follow-up, not this slice.
- The sign-in page another computer shows a window it does not trust yet is kosmos-relay's; if it drops the fragment,
  the home is lost on that first visit and the menu reads as today, never wrong in a new way.
- sessionStorage is per window and per computer address, so a window that went home and out again re-learns its home
  from the switch, which always carries it.

## Tests
- `web.computers-home-10445.test.js` (13), on the shipped functions: Josh's menu (home not connected, Showing, tick
  kept); CONTROL with no home; an online home is a link back, an updating one says so; a browser, a home that is this
  board, an unlisted home and a malformed kept value change nothing; the load block keeps the home in the app only, of
  the right shape, and takes kpt and kfrom out; the switch carries the kept home, else this board, with or without a
  ticket, and nothing when no address is known.
- Mutants, each red: Showing removed; home kept in a browser; shape unchecked on keep; the switch ignoring the kept
  home; any other row taken as home.
- The switcher, reopen and seen tests (4648, 8118, 8325) still pass.

## Round 1 changes
- **Only a page the app loaded from this computer starts a home** (`computersServedHere`: both apps load their own
  board at http://127.0.0.1:<port>). Before, a window that started on a far board (connect mode), or one whose home
  was lost at a sign-in page, would carry the far board as home and mislabel it. Now such a window carries nothing and
  reads as today, which is what the weakest premise above claims.
- **The launch reopen (#8118), Josh's path**, takes this board's address from its own list: it can run before the
  menu's first list. Tested through computersReopen.
- **The top-left button** (kappHeadPaint, worldswOneKosmos) says "Your computers. Showing: <name>" in a far window
  (`COMPUTERS_ON_FAR`, set by computersRender; a var so an early paint reads false).
- A comment says a kfrom is unsigned: it can only choose which listed computer the menu calls the person's own.
- Mutants, each red: served-here dropped; the reopen not noting the address; the button word never Showing.

## Round 2 changes
- **Connect mode is covered for the reported symptom.** An existing comment on main, native-app/main.swift:2195 (#9827, not
  part of this change), says Josh's app usually
  shows another computer's board in connect mode, where the window starts on Kosmos+ and no switch of ours carries a
  home. So a page in the app that was not loaded from this computer's own board (not 127.0.0.1) never calls its own row
  "This computer": it says "Showing", and so does the top-left button, home known or not. The premise: the app sends
  a trip to its own Kosmos+ address back to its own board (#6585, on another computer's page), so a non-loopback page
  in the app is another computer's. Weakest premise: an app in run mode that reaches its own Kosmos+ address from the
  Kosmos+ service site (not another computer's page) would call its own board "Showing".
- In connect mode the home row is still unnamed: the window has no home. The Mac app knows its own address
  (ownKosmosPlusHost) and could hand it to the page; that is a native change, not this slice.
- **The relay gate drops the fragment, for certain.** gate.html clears the whole fragment when it takes `kpt`, so the
  first ticketed switch into an untrusted window loses `kfrom`. Filed as kosmos-relay#949. With the rule above the far
  row is still right; only the home row goes unnamed.
- A failed read no longer resets the top-left button to "This computer" on a far window (only an answer changes it).
- A page served here ignores any kept home, so an unsigned link cannot rename the person's own board.
- Mutants, each red: failed read resets; the far rule dropped; a kept home overriding served-here, in the switch and in
  the menu.

## Round 3 changes, and PigeonPete's app-side finding (card comment 7506548349)
- **The home row is a way home in the Mac app whatever the far board measured.** In the first minute after Josh's
  laptop woke, the far board had it as not connected, so its row was not a link and the menu offered no way home. The
  Mac app takes a navigation to its own Kosmos+ address, from another computer's page, back to its own board (#6585),
  so the home row stays a link there, and is never marked as unable to take the instant switch. The Windows app has no
  such step, so there an offline home row stays plain (it would open an error page). The #8118 pin that the menu uses
  the shared rule now allows exactly this exception.
- **The top-left button needs no list:** it applies the far rule itself, so it is right before the first list arrives
  and after a failed read.
- `COMPUTERS_THIS_ADDRESS` is a var like `COMPUTERS_ON_FAR`, so an early read cannot throw.
- **Browser-check blind spot.** docs/browser-checks/render-computers-4648.js loads the page from file:// with the Mac
  app's handler stubbed, so its rows now render the far rule ("Showing"). Its assertions read links and landed URLs,
  not the state words, so it still passes. (Superseded in round 6: its arm 3 now asserts "Showing".)
- Mutants, each red: the home link dropped; the home link on Windows too; the button needing a list; the instant mark
  kept on the home row.

## Round 4 changes
- **The no-home rule is the Mac app's only.** The Windows app has no #6585: a click on the person's own row there opens
  their own board through Kosmos+, and the gate drops kfrom (kosmos-relay#949), so the rule would call their own board
  "Showing". On Windows a board says "Showing" only when the window's home is known (COMPUTERS_ON_FAR, which now
  decides there); with none, as before. So connect mode on Windows keeps the old mislabel: it needs the app to hand the
  page its own address, a native change.
- On the Mac, #6585 runs in run and both mode. A window that switched to connect mode while keeping a home could offer
  an offline home row that does not go home: noted in the comment, not handled (connect mode starts on Kosmos+, with no
  home).
- The failed-read test now runs on Windows, where the kept flag decides, so it can fail (mutant red).
- Mutants, each red: failed read resets; the far rule on Windows in the menu and in the button; the Mac rule dropped.

## Round 5 (no code change)
- **Connect mode on the Mac:** the person's own row there reads as an ordinary row, because nothing in that mode
  carries a home. The page cannot name it; the native hand-off of the app's own address is kosmos#10448.
- **The label is advisory.** A link that carries a `kfrom` chooses which LISTED row the window calls the person's
  computer, for that window's life. It is never a link target and never matched outside the listed rows, so the worst
  a stale or hostile link does is put the word on another of the person's own computers.
- **The Mac offline-home link** is safe only where #6585 runs (run and both mode). A window that switched into connect
  mode while keeping a home is the one gap, as round 4 says; a switch reloads the window onto Kosmos+, so it is not
  handled here.
- render-computers-4648 arm 1 (no app stub) still asserts "This computer" and holds; only arms with the Mac handler
  stubbed render "Showing".

## Rounds 6 to 8
- Round 6: on Windows the home row keeps the older-Kosmos mark (no #6585 step there); the launch reopen takes this
  board's address only when it passes computerAddressOk; render-computers-4648 arm 3 asserts the in-app far board
  says "Showing" (ran 2026-12-07 23:12, 144 passed).
- Round 7: the loopback host list is pinned both ways in the test.
- Round 8: NITs only. A Mac click on the home row still asks the far board for a ticket first; the far board answers
  403 at once for a page it did not serve from loopback, so the plain navigation is immediate and #6585 takes it home.
