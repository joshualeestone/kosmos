# inspectable-9667: the Mac app's web view can be opened in Safari's Web Inspector

Card: kosmos#9667 (Josh, 2026-12-01 19:32 to 19:51 CST).

## Problem

In the Mac app only, the Kosmos+ notice's Review button and the request sheet's buttons did nothing. The same board in
Safari and Chrome worked, and Playwright's WebKit and Chromium at the app's window size, on the screen Josh was on,
found nothing over the button. The app's own page storage proved the press never reached the page's handler. The cause
could not be read because a shipped WKWebView cannot be opened in Safari's Web Inspector unless the app sets
`isInspectable`.

## What finished looks like

The web view `makeWebView` builds has `isInspectable = true`, so Safari > Develop > this Mac > Kosmos can attach to the
running app; a source test fails if the line is removed or commented out, and if the macOS floor ever drops below 13.3
(where the property arrived) without an availability check.

## Scope

- `native-app/main.swift` makeWebView: one property line, with a comment saying why.
- `native-app.inspectable-9667.test.js`: the source pin.

Not in scope: the root cause of the dead clicks. This change is what lets that be read the next time it happens. The
card stays open for it.

## Decision

Inspectable in every build, not only debug builds: the failure showed up in Josh's installed app, and a debug-only
switch would not have been there. Rejected: a from-source app run on Josh's Mac tonight, because it opens a window on
his live screen and the app's start logic can take over a board on this account's port.

Weakest premise: that exposing the inspector to this Mac's user costs nothing. That user can already read the board's
token file, so the inspector shows them nothing new.
