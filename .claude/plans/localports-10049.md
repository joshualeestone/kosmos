# localports-10049: the Mac app's board window refuses loads to other ports on this computer

Card: #10049 (follow-up from #8909, which did this for the Windows board window). The detail behind the card is held
privately and is not repeated here; this plan says what the app does after the change and how that is proven.

## Outcome

In the macOS app, a page in the board window cannot load anything from another port on this computer. The board's
own address still loads. A link the person clicks to an app of their own on this computer still opens, in their own
browser, as it does today (decided on the card; Josh can overrule it in a sentence).

Not in this slice: a plain browser. That half is a change to the page's own policy in server.js, which #10048 is
changing now; it follows once that has merged.

## The change (native-app/main.swift)

- `isThisComputerHost`, `isOtherLocalLoad`, `localLoadRules`: pure functions. The rules refuse every load to this
  computer, in each spelling of its address, and then let the board's own address through, only while the board
  itself is the page in the window. With no board of its own (a connect computer) nothing local is let through.
- `applyLocalLoadRules` puts those rules on the window when it is made and again whenever the board's address
  changes (`badgeOrigin`'s `didSet`), replacing the last ones. A count makes a slow compile for an older address
  lose to a newer one.
- `decidePolicyFor`: a frame inside the page is not taken to another port on this computer. The rules refuse that
  too; the delegate's check is a second hold and writes the log line.
- `AppDelegate.localLoadsAllowedForSelftest`: set only by the download selftest (whose stand-in for "another site"
  is localhost on the board's own port, which this change refuses to load at all) and by the new selftest's control
  arm.

## Decisions

- If the rules do not compile, the window runs without them and the log says so. Rejected: refusing to load the
  board. A compile failure would then take the whole app down for a second hold, and the bundle build's gate fails
  first if the rules ever stop compiling.
- The rules arrive a moment after the window is made (the compile is not instant). Measured: rules put on a page
  that is already showing apply to what it loads next, so nothing waits for them. In that moment the page has not
  yet shown anything a message carries.
- A bracketed IPv6 address is refused whatever it is. The board window has no use for one.
- The board's own address is let through only as plain 127.0.0.1 and its port, which is what the app loads. The
  same port spelled another way is not the board's address and is refused.

## Weakest premise

That the rules behave on the oldest macOS the app supports as they do on this Mac. They are measured on this Mac
only. The bundle build runs the gate on the build computer, which is also a current macOS. If an older macOS
compiles them differently the app logs it and runs without them; it does not break.

## Proof

- `--kosmos-app-mode-selftest`: 24 new rows (353): which hosts are this computer (6 controls), which loads are
  refused (2 controls), the rules with a board, with none, and with a board address that is not plain 127.0.0.1.
- `--kosmos-app-localload-selftest`, new, 30 rows, in a real web view with the app's own delegate and two local
  listeners. The first 8 rows are a control with local loads allowed: every load must arrive. Then: the delegate's
  check alone; the rules put on a page already showing; a page loaded under the rules; no board of its own.
- The bundle build runs it as a gate (tools/build-kosmos-bundle.sh), reading a timeout or a short run before any
  verdict.
- `native-app.localload-10049.test.js` reads the source for the wiring no selftest can see is missing.
- Mutations on a copy of the source; results in the proof file.
- Every other `--kosmos-app-*-selftest` prints the same on this branch as on main.

## What would change my mind

A page of Kosmos's own that needs something from another port on this computer. I found none: the page's own code
builds no such address.
