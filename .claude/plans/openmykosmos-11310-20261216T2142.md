# openmykosmos-11310: remove the old "Open my Kosmos" hand-off from the Android app (kosmos#11310)

## Why
The browser-based app showed the board without an address bar only if the sign-in page handed the address back to it,
with a one-time code. The page hands off only when it holds that code, and nothing has given it one since the native
shell (#8046). On an Android 15 emulator (2026-12-16, recorded on the card) the tap opened the board inside the app and
never reached `OpenAddressActivity`, also with an old code still saved. What is left is an exported activity any app or
web page can start, and a saved code that never changes.

## What changes
- `OpenAddressActivity`, its `kosmos-open` link in the manifest, `AddressChoice` and the `intent:` branch in
  `BoardWebViewClient` and `ShellLink` go. An `intent:` link in the WebView now falls to the last rule: refused.
- `OldHandoffNonce.forget` deletes the saved code on a fresh start of `MainActivity`. It removes that one key only.
- The two `*_bar_color_dark` colours go: only the activity read them.
- README, phone checklist and the CI suite list follow.

## Kept
- `HandoffNonce`: `PushTapProof` makes and compares a notification tap's proof with it.
- `androidbrowserhelper`: notification delegation is still declared, and it brings the Custom Tabs sign-in uses.

## Coverage that moved, not lost
The deleted tests were the only ones for three rules live code still uses:
- the random value's shape and comparison: `HandoffNonceTest`;
- the agent-name rule against `web/sw.js` `TAP_SESSION`: `AgentSessionRuleTest`, now on both Kotlin copies;
- the look-alike hosts: `ShellLoadLogicTest.isMacHostRefusesLookalikes`, and the Kelvin sign, which lowercases to an
  ASCII k, in `PushLogicTest` and `BoardAllowTest`. `Board.macURL` lowercased before it checked, so it took that one;
  it now checks first.
`BoardWebHandOffTest` becomes `BoardWebLinkGateTest`: an `intent:` link opens nothing, with a control that a link does open.

## Rejected
- A fresh code per launch, so the hand-off works again: it would take a person out of the app into Chrome to show a board
  the app already shows.
- Deleting the whole `kosmos` settings file: the old launcher wrote only this key, but removing one key cannot take more.

## Changes for someone
A `kosmos-open://` link from outside the app stops opening anything. Nothing known sends one without a code.
A sign-in page the old app left open in Chrome still holds its code, so its button stops opening the app until that tab is
reloaded or closed.

## Weakest part
The tap was seen in a small test screen around the app's own parts, not in its main screen with a signed-in account, and
not on a phone. The sign-in page's own hand-off code is in kosmos-relay and stays; with no code it never runs here.

## Done when
- The Android unit tests pass, and the new tests fail with the old parts put back.
- On an emulator the built app answers no `kosmos-open` link, an old saved code is gone after a start, and the tap still
  opens the board in the app.
