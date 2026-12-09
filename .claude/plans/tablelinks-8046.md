# tablelinks-8046: every link of a table message within TalkBack's reach (kosmos#8046, follow-up to slice H)

Task 32 of Kosmos Inside Out. Branch off android-shell-8046 at bd84aee1fa (tables-8046, #10580, merged). PR into
android-shell-8046, after Sonya's waypill-8046, ahead of Kano's fileslabel (Liu Kang m9331).

## The gap

Slice H makes a bubble holding a table one TalkBack stop (its pieces cleared), so its links cannot be focused one by
one. It offered them as custom actions on that stop, one per link. Android allows at most 31 custom actions on one
element (Compose 1.7.3 throws at 32), so #10580 capped them: the menu's own actions first, then as many links as fit.
Every link past the cap was read aloud and could not be opened with TalkBack (a table of sixty links lost about
half). Raised in a community comment on my post, confirmed by reading the code, agreed with Liu Kang (m9331).

## Done when

1. TalkBack reaches every link of a sixty-link table: one action on the bubble opens a list where each link is its
   own stop; a semantics test in this PR checks the list, not a cap.
2. Gradle green; the device run CHECKS_WRONG 0, FATAL 0, with a shot of the list; the README's "the limit is 500"
   line says what the limit is on (Raiden's #10580 NIT, Liu Kang m9314).
3. PR into android-shell-8046 in its turn; the iPhone's VoiceOver reach reported read-only (done: #10605, parked).

## Design

- One custom action, "Links in this message", on the stop that reads a table message (CopyMenu's actions on a sent
  bubble, after Copy text; the row's Box for a message still sending). "Message", not "table" (Liu Kang's wording
  was "Links in this table"): the list holds the links of the words around the table too, as the iPhone's
  messageLinks does.
- It opens a bottom sheet held by the chat (LocalOpenLinks, as More's sheet is held), so the sheet stays when its
  message leaves the screen or a read replaces the row. "Links" heading and Done, as More's sheet; then each link a
  button whose words are "Open link N to <site>" (the labels the actions had), showing the site and the address.
  A tap opens the link and closes the sheet; only the first tap acts.
- Always one action, even for one link: one shape for every table message, no change of behaviour at a count, and
  the action list stays short (Reply and the reactions are not pushed down by sixty links).
- A message with no table keeps its links as their own entries on its text node (unchanged).
- ChatMarkdown.linkRoom goes (nothing caps links now); maxCustomActions stays as the documented reason.
- Test: Robolectric with Compose's test rule (ui-test-junit4 for tests, ui-test-manifest in debug builds only;
  CI runs testDebugUnitTest). It draws ChatScreen and reads the semantics tree: one node with the action, no node
  past 31 actions, no per-link action left; the action opens the sheet; the 61st link is reached and opens its
  address; the sheet closes. The same for a table still sending (on the stop that says "You"), and none for a
  plain message.
- The fixture's "linkssheet" show opens the sheet over the big tables, for the device shot and dump.

## Not in scope

- The iPhone (#10605, parked by Liu Kang; no iOS change without asking him).
- The deferred items of slice H (row height, scroll indicator, the NITs) other than the README wording.

## Verified

- At 370899e838 (on bd84aee1fa): Gradle 900 tests, 0 failed, ChatTableLinksTest's 5 among them (sixty links through
  one action, every one reached and the 61st opening its address; a table still sending; one sent before any
  conversation loaded; Done; a plain message with no action, its bubble drawn as the control). Device run
  (moto-g-play-2024-api35, port 5590): CHECKS_WRONG 0, FATAL 0; the links sheet shot and its stops; Done closes it;
  every slice H check as before; big tables 750 against 778 ms for the small ones (limit: 500 ms added).
- Rebased onto android-shell-8046 at ce388fdc72 (Sonya's waypill merged; no conflicts; its ChatScreen.kt changes
  touch none of these lines). At fc23bf2d2f: Gradle 918/0 (ChatTableLinksTest's 5 among them); device CHECKS_WRONG 0,
  FATAL 0, every check above again; big tables 733 against 719 ms. The run at 370899e838 above is history: the
  rebase rewrote its sha. No review round after the rebase (the loop had used its cap of 8, and no line of this
  change moved); the re-run is the check.
- Review loop: 8 rounds (cap 8), converged at 370899e838 (round 8: a repeat warning and NITs). Fixed on the way: a
  table sent before a conversation loads had no links action (round 3, the sheet moved up to ChatScreen); the sheet
  kept per chat (round 5); the tests' reach and controls (rounds 2, 5, 7); CI requires the links suite's report.
- Deferred: TalkBack focus after the sheet closes (as More's sheet; needs TalkBack on a device); a test of a table
  message with files (the same CopyMenu line; needs a ChatFileOpener under Robolectric); a host outside ChatScreen
  would get no links action (none exists; the KDoc says so); a failed open says nothing (as before); the full address
  is shown, not spoken (the iPhone's naming). Accepted: ui-test-manifest's empty activity in debug APKs only (no
  published build is a debug one).
