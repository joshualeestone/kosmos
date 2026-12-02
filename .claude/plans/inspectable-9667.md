# inspectable-9667: the Mac app's web view can be opened in Safari's Web Inspector

Card: kosmos#9667.

## Why

While working kosmos#9667 (Josh, 2026-12-01: Review and Allow did nothing), the first reading was that the fault lived
in the Mac app's web view, and it could not be checked: a shipped WKWebView cannot be opened in Safari's Web Inspector
unless the app sets `isInspectable`. The fault turned out to be elsewhere (Josh was pressing from a Kosmos+ remote session
on another computer; that is fixed separately on the card). The gap stands on its own: any page fault seen only in the
app is unreadable while it happens. Splinter (20:02) asked for this to ship as a separate change.

## What finished looks like

The web view `makeWebView` builds has `isInspectable = true`, so Safari > Develop can attach to the running app; a source
test fails if the line is removed or commented out, and if the macOS floor ever drops below 13.3 (where the property
arrived) without an availability check.

## Scope

- `native-app/main.swift` makeWebView: one property line and a short comment.
- `native-app.inspectable-9667.test.js`: the source pin.

## Decision

Inspectable in every build, not only debug builds: a fault a person meets is in an installed app, where a debug-only
switch would not be.

Weakest premise: that exposing the inspector to the computer's own user costs nothing. That user can already read the
board's token file, so the inspector shows them nothing new; another user account on the same computer cannot attach to
this user's app.
