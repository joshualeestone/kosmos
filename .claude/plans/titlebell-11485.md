# titlebell-11485: the agent's name keeps room beside the mute bell (kosmos#11485 follow-up)

Built on mutehead-11485 and folded into it (Baron m17725): the two ship as one PR, #11680.

## Finished looks like

- render-titletrunc-9608 passes, including eight new assertions in each pinned run (Tab opening the field, and a click on the mute bell reaching it with the field open, among them), one in the classic look at 730 px (a long name leaves the magnifier, and a click opens it), plus one per engine for each of those two blocks that it ran: in the 440 px row (a wide window beside My Agents) and
  the 500 px row with read-aloud on, a short agent name still fits whole with 8 px more of it (the title is padded by
  8 px for one reading), so a font or locale a little wider does not cut it with nothing red. The 8 px may come from
  slack or from the crumb lead shrinking toward its 3rem floor (the agreed order: search, then lead, then title), so a
  wider font can cut "All agents /" before the name. The 3rem-floor control was red in both Chromium and WebKit.
- In those rows the search gives way first, down to a floor of the magnifier and the pill's padding (34 px; 44 px for
  a coarse pointer). Narrower than 5.75rem its placeholder is hidden (a container query, sized for "Search" at a touch screen's 16 px) rather than cut mid-word, and the magnifier is centred. A
  click anywhere on the pill opens the field (at least 8rem while it has focus or holds a search, so typing and a
  filter in force stay readable), and pressing the pad does not take focus from an open field.

## Decision (Baron, 12-21 20:04)

Option (a): the search's floor drops, keeping #9608's order (the search gives way before the title). Rejected: (b)
accept the cut and repin the check (cuts the one thing a person reads in that row); (c) move the bell out of the row
on desktop (hides the mute state where you mute). Baron's condition: a real margin, not 1 px; if a 3rem floor
cannot give 8 px, the search drops to the magnifier alone.

## Evidence

- Measured: a 3rem floor fails the 8 px check (and so does main's 5.5rem); the magnifier floor passes.
- The magnifier-and-click check fails with either wider floor (the pill is wider than 40 px).

## Weakest premise

That a magnifier alone is still found as the search. render-convmode-5624 keeps pinning that it sits right after the
bell; the hover cursor is the text cursor.

## Known limits

- With the field open, pressing a button in the row (the bell, read-aloud, Back) runs its click but leaves focus in
  the search, so the pill stays open under the press. A keyboard press on a focused button is not affected.
- The 8 px to spare is measured with a fine pointer (34 px pill). On a coarse pointer the pill's floor is 44 px and the
  bell is 44 px too, so the row has less room there; that case is not measured.

- The desktop block also applies to the consolidated layout (body.consolidated); no check covers the pill there.

- The click and mousedown handlers act only where the pill is a query container, which only the desktop shrink block
  makes it, so the phone's full-width pill keeps the browser's own taps. A desktop touch screen (a coarse pointer in the
  desktop block) does get them; that path is checked with a mouse only (Chromium and WebKit), not with a real touch.

- Only the desktop rows reach the new floor (the rule sits in the non-phone block); the phone layout is the mute-bell part's (mutehead-11485.md).
- Wider than these two rows too: at any desktop width, a name too long for its row now takes the search down to the
  magnifier (before, it kept a 5.5rem "Search" pill). That follows #9608's order (the search gives way before the
  title). Baron, 12-21 20:41: keep it ("a Search pill beside a cut name is the worse trade"; scoping to short names
  would be a rule nobody could predict).
- A search in force keeps its pill at 8rem even when not focused, so a long name is cut more while filtering.
- The placeholder query counts the pill's 20 px of padding and border at a 16 px root; at another root size the
  placeholder hides a little above or below 5.75rem.
