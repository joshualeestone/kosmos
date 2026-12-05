# localports-10049: the Mac app's board window refuses loads to other ports on this computer

Card: #10049 (follow-up from #8909, which did this for the Windows board window). The detail behind the card is held
privately and is not repeated here; this plan says what the app does after the change and how that is proven.

## Outcome

In the macOS app, a page in the board window cannot load anything from another port on this computer, written as
an address of this computer in any spelling (see "What it does not cover"). The board's own address still loads. A link the person clicks to an app of their own on this computer still opens, in their own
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
- A new window nobody clicked for (a form the page submits itself to a new window) to another port on this
  computer is no longer handed to the person's browser. This was so on main before this card; review 1 found it.
- `isPersonsClick`: a link the PAGE "clicks" itself (its own click() or a made-up mouse event) to another port on
  this computer is not the person's click, in the same window or a new one. The web view calls both a link
  activation; it reports a button for a real click or key press and none for the page's own (measured here: mouse
  1, Return key 1, click() 0, made-up event 0). Review 2 found this, on main before this card too. For every
  other address a link activation counts as before.
- `KosmosWKWebView`: the board window's web view, with one addition. "Open Link" and "Open Link in New Window"
  from the right-click menu reach the app exactly as a page opening a window by itself does, so the first version
  of the fix above refused the person's own pick (review 3, measured). The web view now notes the pick as it is
  made and the next new window within 1 s is the person's. One pick, one window: the pick ends at the next
  new window of any kind, before anything else is decided there, and at the next link navigation the person made
  (one with a button, in a frame; the page's own click() must not end it) (review 4 measured the first
  version letting a page's own new window through after a pick that had opened no window). Only the menu's
  own kind of new window counts as the pick, never a form or a link the page makes (review 5 measured a pick on
  a link that goes nowhere staying on for the page's next form).
- From the Kosmos+ site's page, the scripted hand-off to the browser (checkout) no longer applies to an address
  on this computer.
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
- When the board's address changes, the last board's rules come off at once and the new ones go on when compiled
  (about a quarter of a second with none). Rejected: leaving the old ones on meanwhile. Review 1 measured that
  they refuse the new board its own page, 5 times of 5. Also rejected: holding the board's load back until the
  compile ends, which puts a wait and a new failure path in front of every start.
- Setting the same board again (a reload) compiles nothing. A compile that failed is tried again at the next set.
- A page script that calls click() on a local link from inside the person's own click on something else is
  refused as well: it reports no button. The board page's message links are plain links, which the person
  clicks directly. Rejected: trusting any link activation, which is what let the page click for the person.
- A bracketed IPv6 address is refused whatever it is. The board window has no use for one.
- The board's own address is let through only as plain 127.0.0.1 and its port, which is what the app loads. The
  same port spelled another way is not the board's address and is refused.

## What it does not cover

- A name that merely resolves to this computer (some other DNS name, this computer's own network name or
  address). These are rules on the text of an address. The board's cookie is kept for 127.0.0.1 alone, so such a
  load does not carry it. The Windows window states the same limit.
- A board the app was pointed at by a name other than plain 127.0.0.1 (the KOSMOS_URL override with localhost,
  say) gets no way through and is refused whole. Every use in the repo is 127.0.0.1.
- A ws:// address on the board's own port is refused too. The page opens none today.
- A page that runs script can lay an unseen link over the whole window, so the person's next real click anywhere
  is "their click" on it and opens their browser at that address. That follows from letting a real click through
  at all; what the page can no longer do is go there with no click.
- A page's own window.open is the same kind of new window as the menu's. While the rules are on the window they
  refuse one to another port on this computer before the app is asked (review 6, measured from a right-click
  handler, timers, a frame, a real key and a real click). A form or link the page makes is another kind and is
  never taken for the pick.
- If the rules did not compile (see Decisions; the app logs it and runs without them), a window.open the page
  times after the person's right-click can be taken for the pick and reach the browser, and the person's own pick
  is then refused (review 6, measured with the rules left off). The two lines that end a pick, at the next new
  window and at the next link navigation, matter only in that state: with the rules on, removing either turns no
  selftest row red, so no row proves them. Measured with the rules off: without the first, about 20 page windows
  rode one pick; without the second, a page window 150 ms after an Open Link pick went through.
- A link pressed through an accessibility tool (VoiceOver, Voice Control, Switch Control) is NOT measured. If
  the web view reports no button for it, as it does for a page's own click, such a press on a link to another
  port on this computer is refused where it used to open. Return on a focused link is measured and opens.
- The selftest compiles its rules under the same name as every other unbundled run on a computer (one folder,
  one identifier). Twelve runs at once showed no interference (review 3).
- Two real paths have no selftest row and were measured by review 7 with its own probes: the launch order (the
  no-board rules and the board's rules compiled in the same turn: 25 rounds, the board loaded its page 25 times
  and another port arrived 0 times), and a service worker that re-fetches every request under the rules (own
  loads arrived, another spelling of the port was refused).
- A board on port 80 would be refused its own page (the web view drops ":80" from the address and the rule that
  lets the board through names its port). Not a configuration the app uses.
- A page script that opens a new window to another local port from inside the person's click (window.open in a
  click handler) is refused without a word. The board page makes no such call.

## Weakest premise

That the rules behave on the oldest macOS the app supports as they do on this Mac. They are measured on this Mac
only. The bundle build runs the gate on the build computer, which is also a current macOS. If an older macOS
compiles them differently the app logs it and runs without them; it does not break.

## Proof

- `--kosmos-app-mode-selftest`: 28 new rows (357), 4 of them for `isPersonsClick`: which hosts are this computer (6 controls), which loads are
  refused (2 controls), the rules with a board, with none, and with a board address that is not plain 127.0.0.1.
- `--kosmos-app-localload-selftest`, new, 47 rows. The last nine: the board loads from a page that is not the
  board under its rules; a link the page clicks is not handed to the browser, same window and new; a link the
  person presses is, both ways, as the control; and the person's pick of Open Link in New Window from the
  right-click menu is, as is Open Link on a link with no new window, and a new window the page asks for right
  after that pick is not, nor after a pick that opened nothing. A board refused its own loads prints a wrong row and a verdict the build reads as the
  product's fault. It runs in a real web view with the app's own delegate and two local
  listeners. The first 10 rows are a control with local loads allowed: every load must arrive, and the new window
  must reach the browser hand-off (which the selftest takes over, so nothing opens). Then: the delegate's check
  alone; the rules alone (the delegate's frame check off) put on a page already showing; a page loaded under both;
  no board of its own; a board set again and loaded in the same breath. One of the loads carries a `user@` part,
  which got past the first version of the rules (review 1, measured).
- The bundle build runs it as a gate (tools/build-kosmos-bundle.sh), reading a timeout or a short run before any
  verdict.
- `native-app.localload-10049.test.js` reads the source for the wiring no selftest can see is missing.
- Mutations on a copy of the source, each aimed at one row; results in the proof file beside this plan
  (localports-10049-pre-challenge.md), written when the review rounds end.
- Every other `--kosmos-app-*-selftest` prints the same on this branch as on main.

## What would change my mind

A page of Kosmos's own that needs something from another port on this computer. I found none: the page's own code
builds no such address.
