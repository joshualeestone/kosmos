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

Rejected: a switch (a defaults key or an environment variable) that turns the inspector on. The fault worth reading is
the one happening now, in the app as it is running; a switch means quitting and relaunching first, which is exactly what
loses it.

Weakest premise: that the inspector gives nothing to anyone who did not already have it.

- **What it gives:** live access to the page, including what the page holds only in memory (its session, the chats on
  screen), and running script as the signed-in page.
- **The app's bridges:** script typed into the inspector runs as the page, so it can call what the page can: the
  microphone bridge (kosmosVoice, under the app's own microphone permission), downloads, the window mode and the sign-in
  hand-off. A program running as the same user cannot borrow the app's microphone permission from a file; it needs a
  person at Safari with the Develop menu on, and that person can already press the microphone in the app itself.
- **No payment page in this view:** a Stripe checkout always opens in the browser, never here (main.swift, the #5169
  navigation rule and its self-test cases for checkout.stripe.com).
- **Who can reach it:** the same user account, through Safari's Develop menu, which that user must turn on.
- **Why that adds little:** anything already running as that user can read the board's token file and drive the board's
  own routes. The Kosmos+ pages this view opens (another computer's board, the sign-in page) keep their sessions in the
  view's cookie store, a file under this user's Library (the app is not sandboxed), so the same holds for them.
- **Someone else at the keyboard:** a screen share with control, or remote support, can open Terminal and read the same
  files; a screen share without control sees only what is on screen, inspector or not.
- **Not measured:** that another user account on the same computer cannot attach (WebKit's inspector runs per user; read
  from Apple's documentation, not tested).

Which web views: makeWebView builds the app's one window (main.swift, the window setup) and three off-screen self-tests
(the download, file panel and JS panels self-tests, run only with their command-line flags). All four become inspectable;
the self-tests show no person's page.
