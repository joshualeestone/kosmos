# perms-8046: answering a permission in the native Android chat (slice A2 of the ChatView audit)

Card: kosmos#8046. Base: built on choices-8046 (A1, kosmos#10325, not merged yet); rebased onto android-shell-8046 once
A1 merges. Asked by Liu Kang (m8525): slice A, questions and permissions, split in two; this is the second half.

Why: #10303's needs-you Answer opens the native chat. After A1 a question can be answered there; a permission still
shows only "asked for your permission", with nothing to press and no word on where to answer.

## Finished looks like

- A live permission the Mac marks as one (`permission` with readable Allow and Deny among the options) draws the
  iPhone's PermissionCard (ios/Kosmos/ChatChoices.swift): "Wants to <what>: <target>." (the what-words in the danger
  colour for a delete), "It says: ...", Allow and Deny at equal weight, the line under them (Sending..., Allowed.,
  Denied., not sure, refused), and Show details (the reason, the detail box at most 14 lines then scrolling, and the
  other options as buttons with their own line). Once settled (Allowed. or Denied.), Allow and Deny go.
- A permission too long to show (`denyOnly` on the live row) draws the DenyOnlyCard: the two fixed sentences and
  Deny only; the press says `denyOnly: true`.
- A permission row with no buttons says where to answer while the agent waits on it (askingNow, askedWay, and the
  base branch's wayThroughLine, which already holds the iPhone's askedLine words): "needs your permission. Answer it on your computer."; a question "Reply here or on your computer."
  until the person has replied after it.
- Rules ported as pure steps in ChatLogic, unit-tested: parsePermission, parseDenyOnly, cardButtons, choicesFor (with
  denyOnly), liveChoices, withoutChoices (drops denyOnly), askingNow, askedWay, waitsOnAnswer,
  permissionDoes, permissionAsk; the press line and the stale-press guard read liveChoices.
- The debug fixture draws a permission card (with details open and a delete), and the deny-only card; screenshots
  in android/evidence/perms-8046.
- Gradle through the heavy queue with the expected count. No live-Mac press (no Mac on the test account raises one).

## Decisions

- **Live row only, kept from A1.** The Mac puts `permission` on every unreported question row while a card is live,
  so the card is drawn on the live row alone, as the deny-only card already is on the iPhone.
- **No haptics** (A1's decision: the Android chat has none yet).
- **Out of scope:** the main-only iPhone work (#9923, #9644, #9857), as in A1.
- **TalkBack groups:** Allow and Deny sit in a traversal group with no label of its own (a label would add a stop the
  iPhone's `.contain` group does not have); the iPhone's "Choices" / "Other choices" group labels are not ported, for
  the same reason.
- **Show details open state** lives with the card on screen, per prompt (`remember(choices.key)`), as SwiftUI's @State
  lives with the view: a new prompt starts closed, and a card scrolled out of the list and back starts closed too.

## Verified

- Gradle testDebugUnitTest + assembleDebug through tools/queued-heavy.sh at 247b9943da (clean tree, the last code
  change): 665 tests, 0 failures, 0 errors, 0 skipped; 665 is the `@Test` count in app/src/test.
- Fixture screenshots on a read-only Android 15 emulator (port 5590, headless) at 247b9943da, light, dark and large
  text, Show details opened by a real tap; no crash in the log. In android/evidence/perms-8046 with its README.
- Not done: a press against a live Mac. No Mac on the test account can raise a permission prompt.
