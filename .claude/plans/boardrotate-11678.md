# boardrotate-11678: keep the in-app web page across a rotation (kosmos#11678)

Card: kosmos#11678, found in the #8046 dry-run device check (main bdbc822329). Owner: Sub-Zero (Liu Kang m11317).

## Done when

- A rotation on the Kosmos+ page's "Choose your Kosmos+ address" step keeps the step, and the words in its box.
- A rotation on a board page keeps the page (reasoned from the code: the same WebView, and the Agents poller is in
  `remember`, which a rotation handled in place keeps; not seen without a connected computer).
- A light/dark switch still draws the bars and the page in the new look.
- A guard test pins which changes the activity handles in place.

## Decisions

- **Rotation and size changes are handled in place** (`android:configChanges="orientation|screenSize|screenLayout|
  smallestScreenSize"` on MainActivity). The WebView lives, so the page, any step open in it and typed words stay.
  Compose lays out again with the new size. The rest of the app already keeps its state across a recreation
  (rememberSaveable, ChatPollers, RoomsPollers), and with no recreation that state simply stays where it is.
- **Rejected: saving the page address and loading it again.** The address step is shown inside the sign-in page
  without changing the page's address (coordinator/src/signin.html `show(step)`), so a reload lands on the account page
  anyway; and the saved address could hold a sign-in hand-over, which should not be written into saved state.
- **Rejected: handling uiMode (light/dark) in place too.** KosmosLauncherTheme's status and navigation bar colours and
  light-bar flags are read when the activity is made, and the page's own light or dark look follows the theme; handled
  in place they would stay in the old look. So a light/dark switch still makes the activity again, and the page goes
  back to its first page as before. That half of the card stays open, said on the card.
- fontScale, density and locale are left to recreation as well, as before: this card is about rotation, and handling
  them in place was not looked into.
- **The debug fixtures in the app's theme handle the same changes** (Agents, AgentsHost, Chat, Rooms fixtures), so a
  rotation checked through them is a rotation as the app takes it. The recreation path (kosmos#10334's restore) is now
  reached by a light/dark switch, in the app and in the fixtures, so earlier rotation evidence taken through the
  fixtures stands for that path. ActivityConfigTest pins MainActivity and the four fixtures.
- **The chat follows a reader at the newest message when its width changes.** With no recreation, kosmos#10334's
  restore no longer runs on a rotation, and the viewport watch only followed a shrink in height. Measured under
  Robolectric before the fix: narrowing the chat at the same height (a split-screen resize) left the newest message off
  screen; landscape to portrait passed only because the extra height covered it. The watch now follows on any width
  change too, for a reader who was at the end (the same loose test as before), and on a change of the screen's width
  (LocalConfiguration.screenWidthDp sets a bubble's widest, and on a device it can arrive a frame after the list's own
  size). Measured: the screen width changing alone left the newest message's end below the list before that second
  watch, and passes with it. ChatRotateFollowTest holds the narrow case, the screen-width case, the rotation case (size
  first, the screen width a frame later) and a reader part way up who is not moved.
- **The edge of "at the end":** the width follow uses the chat's existing loose rule (the second newest line on screen),
  the one a new message and the keyboard already use, so a reader one message short of the newest is taken to it on a
  rotation, where before the recreation put them back at their saved place. Kept on purpose: one rule for every
  follow. Rejected: the strict rule (the newest wholly shown) for width only, which would leave a reader at the end of
  a long newest message unfollowed. ChatRotateFollowTest pins this edge (its control, the width watch removed, left
  that reader where they were). Not pinned by a test: a first layout that comes after the screen width already
  changed; the first reading of each width is skipped (the != 0 guards), reasoned from the code.
- **A resize keeps the reading from before it.** A rotation's two sizes (the list's, then the screen width a frame
  later) gave a reader a few messages up a first frame where the taller list, its bubbles not yet rewrapped, showed the
  second newest, so the second frame followed them. Measured: positions 25 and 26 of the test's conversation moved
  before; a resize frame that does not follow now keeps the earlier reading, and ChatRotateFollowTest pins position 25.
  The same rule lets the next resize frame try again after a drag refused a follow.
- **Seen on the emulator (debug build, ChatFixtureActivity):** a long-press menu open on a message that stays on screen
  moves with its bubble through a rotation (landscape to portrait, the menu's left edge on the bubble's); one whose
  message leaves the screen closes, as the menu is built to. A reader at the newest message stays there.
- **Comments and the README that named a rotation as a recreation now name a light/dark switch**, or say a recreation,
  since a rotation no longer makes the activity again. Comments that say a rotation keeps something are left: that is
  still what happens.

## Weakest part

Handling rotation in place is a change for every screen, not only the WebView. Nothing found in main reads the
configuration outside Compose except SweepDots (it reads the text and display size as it measures) and LinkPreviewCard (a no-op
onConfigurationChanged). The chat's rotation code (kosmos#10334) restores from saved state, which now simply is not
needed for a rotation. Checked on the emulator: a rotation in the Kosmos+ page; what would change my mind is a screen
that lays out wrongly after a rotation without being made again.

## Checks

- ActivityConfigTest: the manifest's list, with a control on a made-up manifest.
- Emulator (debug build): the address step kept across a rotation; a light/dark switch draws the new look.
