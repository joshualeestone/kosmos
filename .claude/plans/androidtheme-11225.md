# androidtheme-11225: the Android app's frame in Kosmos's colours, light and dark (kosmos#11225)

## Done when
The tab bar, text size panel and could-not-load page follow the phone's light or dark setting in Kosmos's colours; a test
fails if a bare MaterialTheme comes back; looked at on a hosted emulator, both ways.

## Decisions
- One theme, KosmosTheme, built from the tokens the native Agents screen already uses (agentsPalette). Every role is
  named, so no component can fall back to stock purple.
- A hairline on top of the tab bar: in light mode the bar (white) and the page (near white) ran together.
- The sign-in screens keep their own theme: same mapping, already right.
- The debug fixture screens use it too, so a test or store picture shows the app's real colours.
- Rejected: colouring only the tab bar. The text size panel and the could-not-load page had the same fault.
- Weakest premise: what the board's own web page shows behind the status bar strip; the strip is now the app's ground.
