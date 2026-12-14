# shellfix-8046: fixes from the shell-to-main challenge loop (kosmos#8046)

Side branch off android-shell-8046 (dc8aaab729), side PR into android-shell-8046, merged by Liu Kang (m9421:
fixes from the main PR's loop go through side-branch PRs, never straight onto the shell branch).

## Finished when
- Every finding the shell-to-main loop (rounds 1 to 9) marked FIXED on shellfix is in, each with a unit test or a
  named reason it has none (device-verified UI).
- `:app:testDebugUnitTest :app:assembleDebug :app:assembleRelease -PkosmosNoPush` green on this head, and the release
  guard refuses a release with no Firebase settings and no -PkosmosNoPush (local control).
- Device check on 5590 (Liu m9440): post in a project room as the test account and wait for it to settle, the app
  still alive (the Rooms.flat regex BLOCKER, which JVM tests cannot catch); the same once in a chat; logcat kept
  around each settle with no account details.

## What
Fixes across the native shell found by the loop: Android-only regex flag (Rooms.flat), seen marking after a press,
renderer death handling, sign-in flight and Allow poll, SignInHttp and push registrar hardening, link reading,
chat caches, room loop keys, evidence scripts that could take over another agent's emulator, CI must-run list and an
always-on unsigned release build, README push and CI sections. The ledger, finding by finding, is in the main
PR's proof (android-shell-8046-pre-challenge.md).

## Decisions
- RegexFlagGuardTest fails on `(?U)` or UNICODE_CHARACTER_CLASS anywhere in code under src/main: the flag passed every
  JVM test twice and crashes on Android's ICU engine.
- A release with no Firebase settings fails unless built with -PkosmosNoPush; CI passes it and says so on the run.
- Deferred, named in the main PR: Keystore reads on the main thread; tokens in the saved-instance Bundle; ported
  iPhone logic not yet called; board-page downloads (#10666); a visible fallback when the WebView lacks
  document-start scripts.

## Weakest part
Round 9's warnings were fixed after the last review round (Splinter's cap), so no blind pass has read those fixes.
They are unit-tested, and the renderer rebuild and room settle are checked on the emulator, not on a phone.

## What would change my mind
A device run that shows a room post or a chat message crashing or not settling, or a Gradle failure on the stacked
bridge or signout branches that comes from a change here.
