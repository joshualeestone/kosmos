# iosteamicons-11194: the iPhone's list of ready-made teams shows each team's icon (kosmos#11194)

Built on iosteamlook-11189 (kosmos#11189), so this branch carries both.

## Done when
In New Agent on the iPhone, each ready-made team shows what the computer's page shows for it:
- a team with its own picture: that picture, from `/market-art/<key>-icon.webp`
- any other team: its heading's icon in its heading's colour, from the `look` the board sends

## Decisions
- The 77 ordinary teams get no new icons (Josh's ruling on #11192, 2026-12-15).
- The heading icons are Apple's own symbols for the names the page draws. Weakest premise: they are close to the page's
  drawings, not identical. Josh preferring exact copies would change it.
- The room logic tests read web/index.html and hold the names and colours to it, so the two cannot drift silently.

## Not yet
- Not seen on a phone. The draft PR exists only so the hosted Macs take the pictures; it is not to be merged until Josh
  has seen them (Splinter, 2026-12-15).
- Full validation runs once, before the real PR.
