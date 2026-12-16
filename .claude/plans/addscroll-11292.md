# kosmos#11292: a dialog taller than the window scrolls inside its dim

## The fault

Settings > AI Models > Add a provider sits in `.rm-back`, a fixed flex box that centres its dialog with
`align-items: center` and has no `overflow`. A dialog taller than the window loses its top and bottom, and nothing
scrolls them back (Qwen at 1280x720 is 866px tall: the title above the top edge, Close below the bottom).

## The call

Fix it on `.rm-back` for every dialog, not on this one dialog:

- `.rm-back` gets `overflow-y: auto; overscroll-behavior: contain;` and `align-items: flex-start`.
- `.rm-back > .rm-box { margin-block: auto; }` centres a dialog that fits and drops to 0 for one that does not, so its
  top is never pushed above the scroll's reach.

Rejected:

- **A scroll box on `#acct-add-dialog`**, as #5956 gave New task. #5956's own comment says why it was scoped away from
  this dialog: the provider list hangs past the dialog's edge on purpose, and a scroll box on the dialog clips it. With
  the dim as the scroll box, the list hangs as before and the dim scrolls to it.
- **`align-items: safe center`.** It says the same thing in one keyword, but older WebKit (the Mac app is a WKWebView on
  the person's macOS) drops the declaration, which would leave today's fault there. Auto margins work everywhere.
- **Only this dialog.** At 844x390, measured on main, only Add a provider overflows with its default content, but
  several are close (rename a world 348px of 390) and any of them grows with long text or a larger font. One rule covers
  them all; the check makes each one taller than the window and asks that its top and controls be reachable.

Left as they are: New task, the access dialog (#ra-modal) and the picture editor keep their own scroll boxes (they fit
inside the dim, so it never scrolls for them). `.rm-back.pv-back` (the file preview) is `display: block` and its child
is not an `.rm-box`, so neither new rule changes it.

## `frRevealReason` (the card's "to know when building")

It is not on main: it is in Subzero's open #11255 (kosmos#11254). Once both land, the failure line of a sign-in in
Settings can be below the dialog's visible part, and a plain `scrollIntoView({ block: 'nearest' })` brings it into view
because the dim now scrolls. Whether Settings should do that is #11255's to decide; noted on #11292 and #11254.

## Weakest premise

That no dialog relies on the dim NOT being a scroll container: for example a popup positioned against the viewport
that is now clipped by the dim's scroll box. The check's arm 5 reaches every dialog's top and first and last control,
and arm 4 reaches the last entry of the provider list; a popup inside some other dialog is not covered.

## Check

`docs/browser-checks/render-dialog-scroll-11292.js`, Chromium and WebKit:

1. Add a provider, each provider, at 1280x720, 1024x640, 844x390, 390x664: title, every shown control and Close reached.
2. A mouse wheel over the dialog scrolls it.
3. A dialog that fits stays centred (control for the alignment change).
4. The provider list opens and its last entry is reached.
5. Every other `.rm-back` dialog, made taller than an 844x390 window: its top and first and last control reached.

It must fail on main's page (arm 1 at least) and pass on this branch.

## Review 1 (Opus)

- MAJOR, fixed: "Kosmos has been updated" (#whatsnew) and the invite step put a `.wn-box`, not a `.rm-box`, on the dim,
  so `.rm-back > .rm-box` left them stuck to the top. The rule is now `.rm-back:not(.pv-back) > *`; the check asserts
  #whatsnew is centred (it is on main and here) and makes it taller than the window with the others.
- MINOR, fixed: the provider-list arm now asserts the list hangs past the dialog's bottom edge (718 against 571).
- MINOR, fixed: arm 5 names any dim it cannot open (the file preview; #fedinv-modal is not displayed in this mode)
  instead of skipping it silently, and takes any box, not only `.rm-box`.
- NIT, fixed: page errors are asserted in every section.
- NIT, fixed: the dim is `overflow: hidden auto`, so a wide child clips sideways as the window's edge did, with no
  sideways scrollbar.
- Check: a control drawn 0 wide (the App Store badge, whose picture does not load on file://) is skipped; it was the
  element under its own centre only by accident in WebKit.

Results: main 56 failures (14 Add a provider, 2 wheel, 40 other dialogs made taller), this branch 120 of 120.
render-dialog-gutter-4506.js (the surface gate maps .rm-back to it): 52 passed on this branch.

## Review 2 (Sonnet)

No blocker or major. MINOR, fixed: rows in arm 5 whose box scrolls itself (#whatsnew, New task) are labelled so, since
they cannot go red from the dim change. NIT on WebKit bottom padding: WebKit passes every reach test, no change.

## Review 3 (Opus)

No blocker or major. MINOR, fixed: a dim is hidden and shown, never rebuilt, and kept its scroll offset, so a tall
dialog scrolled down once reopened part-way with its title off the top. One MutationObserver on `hidden` (dimsOpenAtTop,
before closeAcctAdd) puts any dim back at the top when it opens, then brings a control the open code focused back into
view. New arm: Add a provider scrolled to 499, closed, reopened at 0, in both engines. Control: with the observer
removed from the page that arm alone fails (reopened at 468 in Chromium, 499 in WebKit), 122 others pass.
NIT on focus scrolling the title away: covered by the same code; a focused control in view is right for the keyboard.
Results now: main 58 failures, this branch 124 of 124.

## Review 4 (Sonnet): converged, no change

No blocker or major. MINOR, checked and closed: every one of the 25 dims in the markup starts hidden and opens by its
hidden attribute; the three built in JS (#whatsnew, #invitestep, the file preview) are removed on close and rebuilt on
open, so they start at the top anyway. MINOR left: a re-render that hides and shows an open dim in one task would snap
it to the top; no such path found. NITs (the preview dim matched, scrollIntoView reaching ancestors) harmless.
