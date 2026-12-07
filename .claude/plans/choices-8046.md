# choices-8046: answering an agent's question in the native Android chat (slice A1 of the ChatView audit)

Card: kosmos#8046. Base: android-shell-8046 at 381bba2ccd. Asked by Liu Kang (m8525): slice A of the audit
(comment 7470672658), the reducer first, matching the iPhone's flow on the shell tip; split into questions then
permissions if it runs big. It does, so this PR is A1, questions; A2 (the permission card and the deny-only card)
follows as its own PR.

Why first (Liu Kang): #10303's needs-you Answer opens the native chat, where today a question cannot be answered.

## Finished looks like

- A question the Mac says can be pressed now shows its options as buttons in the agent's bubble, as the iPhone's
  QuestionBubble (ios/Kosmos/ChatChoices.swift), and a press answers it through the same request.
- The rules are the iPhone's, ported as pure steps in ChatLogic and unit-tested: parseChoices (asking, asked, not
  presence off, the question's key), pressRequest, pressResult, choicesState, armStep (a lasting choice needs a
  second press within 15 s, none sooner than 0.6 s), and the 6 s answered lock.
- The poller sequences a press as BoardClient.press does: one at a time, never while a typed send is in the air; a
  typed send waits while a press is in the air ("Still sending your choice. Try again in a moment.", words kept).
- No thread read, no buttons: a refused or unanswered read drops them, and so does opening the chat again.
- Gradle passes through the heavy queue with the expected count. No device reading: no live Mac on the test
  account can raise a question (named as not done in the PR, Liu Kang m8525).

## Decisions

- **Split A** (allowed by Liu Kang): questions here, permissions in A2. A permission row keeps today's stand-in line
  in A1. The pure choicesState is ported whole (its card part included), since it is one function and A2 needs it.
- **Where the state lives:** pressing, the answered lock, the armed choice, the press line and the unsure key are
  in ChatPoller.State, not the screen, so the JVM tests drive them with a clock. The iPhone keeps `armed`, the unsure
  mark and the press line in the view and clears them when the chat goes away; here `reopen()` clears them, and it
  runs on a rotation too (the activity is recreated), so a rotation also drops them and hides the buttons until the
  next read. Kept across both: a press in the air and the answered lock, which are about the Mac, not the screen.
- **Try again waits for a press** too (BoardClient.retry and sendAgain refuse while pressing): it types into the same
  window, so it gets the same wait line as a typed send.
- **The ETag is dropped only when buttons were dropped.** The iPhone's dropChoices clears its tag on every refused or
  unanswered read; here only when there were buttons to drop, which keeps the read loop's existing tested behaviour
  and still stops a 304 from leaving the buttons away while the Mac asks.
- **Buttons on the live question only** (challenge rounds 7 and 8). The iPhone gives the buttons to every
  unreported question or permission row; here only the live ask's row draws them, and only when it is a question with
  no permission request. So a press is always under the words it answers, and in A1 a permission the Mac marks as one
  (`permission` or `denyOnly`) draws no buttons. A prompt whose card did not parse comes without either and is a plain
  question, as on the iPhone. For A2: the Mac puts `permission` on every unreported question row while a card is live
  (only `denyOnly` rides the last one alone), so A2 keeps the live-row rule when it draws the card.
- **A press checks its question is still the conversation's** (challenge round 11): a tap on a frame drawn before a
  drop or a reopen sends nothing. The iPhone relies on its buttons being gone.
- **The follow key carries the line under the buttons**, so an arm note or "Sending..." growing the last row is followed
  when the reader is at the end, and buttons arriving on a row already shown are too (rounds 9 and 11).
- **A question bubble has no time, tail or long-press**, as the iPhone's QuestionBubble (its own layout).
- **Deferred (NITs):** a "Choices" group label for TalkBack, and announcing the line under the buttons the first time
  it appears (a live region announces changes reliably, a newly added node not always).
- **No haptics:** the Android chat has none anywhere yet (audit row 44); not added for one control.
- **Out of scope** (Liu Kang m8525): iPhone chat work on main newer than the shell (#9923, #9644, #9857); the
  "Reply here or on your computer" line for a question with no buttons (askingNow) goes with A2, which owns where
  to answer.

## Verified

- Gradle `:app:testDebugUnitTest` through tools/queued-heavy.sh: 648 tests, 0 failures, 0 errors, 0 skipped, equal to the
  `@Test` count in android/app/src/test (648), at the last code change (2173cc6cbc, clean tree). The race test for a
  press landing during a Try again's session read was shown to fail with its fix taken out (round 5 control).
- The debug fixture drawn on a read-only Android 15 emulator (port 5590) in every button state, light, dark and font
  scale 1.5, no crash: android/evidence/choices-8046. Two line heights were fixed from what it showed.
- Not verified: a press against a live Mac. No Mac on the test account can raise a question (named in the PR).
- Challenge loop: blind reviewers alternating opus and sonnet; see the proof file for the rounds.
