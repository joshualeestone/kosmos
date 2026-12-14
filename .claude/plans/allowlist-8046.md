# allowlist-8046: Android Screen 10, every computer asked one by one (kosmos#8046)

## Why
The iPhone asks each of the account's computers in turn to allow a new phone, and shows them as a list with a
check mark as each allows (kosmos#9670, Josh 12-01 20:06). Android's native sign-in stopped at the one-computer
Allow step. This is the same screen on Android, the tenth of the native sign-in screens on card #8046.

## What finished looks like
On the Android Allow step, when the account has a computer, the phone asks every computer in turn with the session
just issued. The list shows the code, a row per computer with its state, Skip on the one being asked, Continue or
Done, and Ask again when none allowed. Each computer that lets the phone in hands its gate session to the board's
WebView, so the board opens without asking again.

## How
- `board/BoardLogic.kt`, `board/BoardHttp.kt`: the Android board client, ported from the iPhone's BoardLogic and
  BoardClient: the account's computers, the asking order, Kosmos+'s handoff, the gate's nonce and the key's proof,
  the session post and the gate's answers.
- `board/AllowList.kt`: the run. One computer at a time; Skip; Ask again; a resumed run keeps its answers.
- `signin/NativeSignInScreen.kt`: the list on the Allow step. `signin/NativeSignIn.kt`: the saved answers and the
  rule for when the list holds the account watch (`listHoldsWatch`, `watchApplies`), both pure and tested.
- `signin/KeystoreDeviceKey.kt`: `kept()`, a read that never makes a key.

## Base
The Android shell branch `android-shell-8046`, stacked on onetapandroid-9731 (PR #9807): both change the Allow
step. Rebased 2026-12-03 onto #9807's head after its review moved the one-tap flag into the step. The overlap was
one repeating conflict (the Allow poll's signature beside new helpers), resolved keeping both; 224 unit tests and
assembleDebug pass on the result. Opens as its own pull request once #9807 is in the shell.

## Decided, and recorded rather than fixed
- A new run can start while the old run's network call to the same computer is still in flight (8 to 15 s). For
  a gate with no proof key, pressing Allow in that window can show a second Allow card: one extra tap, narrow.
- The computer that allowed is not remembered: Android keeps no last-used computer yet, so the list asks in its
  default order and the board may open a computer that did not allow this phone, which then asks once more.
- With one tap on (kosmos#9731), the list still shows the code large. The list is the code-matching screen.
- The phone does not send the WebView's existing session cookie when it posts a new session, so a computer keeps
  the old one until it ages out (at most 16 per device).

## Weakest premise
Nothing here has run on a phone or an emulator (none is booted while Josh is at the computer). Two findings rest
on how Android's HttpURLConnection reports a 401; they are handled both ways but were not seen on a device.
