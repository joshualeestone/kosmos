# pushchat-8046: no notification for the chat on screen (kosmos#8046 slice F, audit item 9)

Base: android-shell-8046 at f29c9d6564 (D merged). Agreed with Liu Kang (m8731): build it as unit-testable logic, and
say plainly it was never seen against a real push (no google-services.json yet, so no build receives one).

## Finished means

1. A native push that is the open chat's own reply or needs-you, from its own Mac, draws nothing while the chat shows with
   the app in front; every other notice still draws (PushLogicTest, PushNoticesTest through the service).
2. The chat sets the value while it is composed and its activity started, clears it when the activity stops (the
   activity's real lifecycle, driven by ChatOnScreenTest), when it closes, and leaves a value it did not set.
3. The PR and README say it was never seen against a real push.

## Decisions

- Ported rule: PushBridge.showsBanner (PushBridgeLogic.swift:203-211). Drop only kinds `replied` and `needs_you`, same
  session, address equal to the Mac's host ignoring case. A notice with no kind shows (an older coordinator). The relay's
  FCM data carries kind, address and session (kosmos-relay coordinator/src/fcm.rs).
- "On screen" = ChatHost composed and its lifecycle STARTED. ChatHost is composed only while the Agents list shows it
  (AgentsHost: listShown and a chat), so a chat under another tab or a board page is not on screen. STARTED, not RESUMED:
  in split screen a started chat is still visible, as the iPhone's foreground.
- The value lives in PushNotices (@Volatile: FCM calls the service off the main thread). A closing chat clears it only if
  it is still its own (PushLogic.afterClose), so the next chat's is never cleared by the last; the iPhone clears by
  session alone (review 3 there: a computer switch must not leave a stale value); here the effect is keyed on Mac and
  session, so a switch disposes the old one first; for one host the "only its own" clear is defensive (Compose
  disposes the old effect before running the new one), and ChatOnScreenTest checks it by setting another value by hand.
- ChatOnScreen reads the lifecycle itself rather than taking ChatHost's foreground flag, so the background case is
  tested through a real activity's stop and start: on Android a data push arrives in the background too (the iPhone's
  willPresent runs only in front), so this link is what keeps a backgrounded chat from swallowing its notices.
- Rejected: dropping the notice in PushNotices.show (it also serves other paths); suppressing `ready` and `posted` too
  (the iPhone shows them; a ready is news the open chat does not carry, a room post is another screen).
- One call line in ChatHost (after the foreground effect), clear of Kano's haptics lines (#10369).

Weakest part: never run against a real push; the FCM path is covered only from the service's handle() inward. Would
change my mind: a real push on a device drawing a notice while its chat shows (then the lifecycle or the host match is
wrong).

## Verified

- Gradle `:app:testDebugUnitTest :app:assembleDebug` through tools/queued-heavy.sh at 13e6d3785d (the last code change,
  2026-12-07 10:30 CST): TALLY 746 tests, 0 failures, 0 errors, 0 skipped; ChatOnScreenTest 3, PushLogicTest 24,
  PushNoticesTest 10, all passing.
- Not run: a real push (no google-services.json on any build), a device, a locked screen. That the new tests fail on a
  broken rule is reasoned from each assertion (a changed value at every step), not run against a broken build.
