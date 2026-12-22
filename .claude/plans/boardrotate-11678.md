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
- fontScale, density and locale are left to recreation as well: SweepDots reads fontScale when made.
- **The debug fixtures in the app's theme handle the same changes** (Agents, AgentsHost, Chat, Rooms fixtures), so a
  rotation checked through them is a rotation as the app takes it. The recreation path (kosmos#10334's restore) is now
  reached by a light/dark switch, in the app and in the fixtures, so earlier rotation evidence taken through the
  fixtures stands for that path. ActivityConfigTest pins MainActivity and the four fixtures.
- **The chat follows a reader at the newest message when its width changes.** With no recreation, kosmos#10334's
  restore no longer runs on a rotation, and the viewport watch only followed a shrink in height. Measured under
  Robolectric before the fix: narrowing the chat at the same height (a split-screen resize) left the newest message off
  screen; landscape to portrait passed only because the extra height covered it. The watch now follows on any width
  change too, for a reader who was at the end (the same loose test as before). ChatRotateFollowTest holds the narrow
  case, the rotation case and a reader part way up who is not moved.
- **Comments and the README that named a rotation as a recreation now name a light/dark switch**, or say a recreation,
  since a rotation no longer makes the activity again. Comments that say a rotation keeps something are left: that is
  still what happens.

## Weakest part

Handling rotation in place is a change for every screen, not only the WebView. Nothing found in main reads the
configuration outside Compose except SweepDots (fontScale, still recreated) and LinkPreviewCard (a no-op
onConfigurationChanged). The chat's rotation code (kosmos#10334) restores from saved state, which now simply is not
needed for a rotation. Checked on the emulator: a rotation in the Kosmos+ page; what would change my mind is a screen
that lays out wrongly after a rotation without being made again.

## Checks

- ActivityConfigTest: the manifest's list, with a control on a made-up manifest.
- Emulator (debug build): the address step kept across a rotation; a light/dark switch draws the new look.
