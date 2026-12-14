# haptics-8046: Android native chat haptics (kosmos#8046 audit item 10)

Side branch: haptics-8046 off android-shell-8046 (7801a59e49), one PR into android-shell-8046. Liu Kang's card (m8704).
Source: the parity audit on #8046 (comment 7470672658), item 10 "Smaller": haptics on send, failure and decision; the
iPhone's ios/Kosmos/Haptics.swift and its ChatView call sites on main (kosmos#8246); Kano's #10329 review nit 2.

## Done when
- A send past the screen's checks taps lightly; a send the app keeps back buzzes the error pattern.
- An Allow or Deny on a permission card, or the deny-only No, taps firmly once the answer has gone (Sent), not on the
  arming press, not when not sure; a plain question's buttons and a card's "more" options do not.
- While the chat is shown, any press refused, a row's Try again refused (no answer included), and a phone-sent message
  turning failed buzz the error pattern, once each; a retry that fails again buzzes again; one that fails in the
  background does not, nor an answer landing after the chat was rotated or closed (see Decisions).
- The phone's own touch feedback setting off silences all of it (measured on an emulator).
- Gradle :app:testDebugUnitTest green through queued-heavy, ChatHapticsTest included.

## What
- android/.../chat/ChatHaptics.kt (new): one function per piece, as the iPhone's Haptics enum: sent(), decided(),
  failed(); the pure rules beside them (constant per Android version, decides, failedIds, newFailure) and the two small
  drivers (sending, pressed, watchFailures).
- ChatHost: a LocalView, the watch, and one call each in onSend, onPress and onRetryRow (ChatHaptics.sending, press,
  retryRow, so the wiring is tested against a real ChatPoller in ChatHapticsTest). ChatScreen.kt: no change
  (Sub-Zero's #10356/#10357/#10362 and Johnny's chatfiles-8046 stack through it).
- ChatPoller.retryRow returns true when the Try again was refused (no session, or the Mac's no, or no answer, as the
  iPhone's `out.refused`).
- ChatPoller.press takes an onResult callback, called with the result before the read after the press, so the tap lands
  as the answer does (ChatView taps inside its switch, before `await read()`), not a read later.

## Decisions
- View.performHapticFeedback without FLAG_IGNORE_GLOBAL_SETTING, not the Vibrator service: it is the touch feedback
  the phone's setting governs, needs no VIBRATE permission, and does nothing on a phone with no vibrator. Rejected: a
  Vibrator with VibrationEffect predefined effects (follows the ring and vibration settings, not touch feedback, and
  needs a permission). Rejected: Compose's LocalHapticFeedback (its types are two, LongPress and TextHandleMove, in this
  Compose version, too few for three feels).
- Constants: sent CONTEXT_CLICK (light); decided CONFIRM on Android 11+, VIRTUAL_KEY before; failed REJECT on Android
  11+, LONG_PRESS before (the strongest older one, so a failure never feels like a success).
- The calls sit in ChatHost, where the send and press results are known, so ChatScreen.kt carries none.
- "In front" is the host's lifecycle at least STARTED, read at each change (the iPhone's `visible`).
- Silent where the iPhone buzzes: a press or send that finds the session ended hands back to sign in instead. And a tap
  whose answer lands after a rotation or a close goes to the old view, which plays nothing (bounded: one request and
  one read). Rejected: a process-wide "current view" holder, more moving parts for a tap the person has left behind.
- Not built: anything for incoming messages, streaming, scrolling or typing; pick 2 (task done); pick 5 (the Agents
  swipe star) is the Agents list's, not this card's. The iPhone's room post taps (RoomView sent/failed) and the sign-in
  failure buzz (SignInView) are outside the chat and not ported here; they belong with the rooms and sign-in slices of
  #8046. No Kosmos setting.
- A send that fails at once (no answer in a few milliseconds) is felt as the error pattern only: the phone replaces the
  light tap with the buzz (the emulator shows the tap cancelled_superseded after about 4 ms). Kept: the failure is the
  thing to feel.

## Weakest part
How each constant FEELS on a real phone: an emulator shows that a vibration was asked for and with which effect, not
what it feels like, and OEMs map CONTEXT_CLICK and CONFIRM differently. What would change it: a person on a real
Android phone saying the send tap is too faint or the failure reads like a success.

## Tests
- ChatHapticsTest (Robolectric): constants per version, no tap asks to ignore the setting, sending/pressed outcomes,
  decides (card Allow/Deny, more options, plain question, deny-only, an earlier reported card), failedIds, newFailure,
  the watch (seeded, once per failure, a retry failing again, background silent), and retryRow's answer.
- Emulator: the real ChatHost in AgentsHostFixtureActivity (Mac under .invalid, no sign-in): a send fails, and
  dumpsys vibrator_manager is read with haptic_feedback_enabled 1 and then 0.
