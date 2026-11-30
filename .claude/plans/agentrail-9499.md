# #9499: at narrow widths the agent page keeps an icon rail and the conversation, with the panel as an overlay

Card: https://github.com/joshualeestone/kosmos/issues/9499 (Josh 11-30 13:47 CST). Never ask for Josh's screenshots.

## Read on main c2f69094f2 (nothing built, nothing measured yet)
- The agent page is `#panel-detail` (web/index.html ~13621): `.dbody` is a grid of `.dleft` (portrait, name, status, `#d-nav`)
  and `.dsecs` (the sections; `#d-sec-talk` is the conversation). `#d-nav` (~13895) holds Direct Message (`data-go="talk"`),
  `.dnav-pack` (Profile, AI Settings), Swarm Settings (hidden unless a swarm); Files is shown under the nav in `.dleft`.
- It stacks below 56rem: the `@media (max-width: 56rem)` block at ~3982-3998 makes `.dbody` one column and lets the page scroll.
  The talk-fill rules at ~3705-3800 (56.01rem and up) give the conversation the full height.
- Phones (40rem and below) have their own layout (#718): a row of buttons above the conversation.

## Plan
1. Between 40rem and 56rem (and below 40rem only where the pointer is a mouse, so a phone keeps #718): `.dbody` is
   `64px minmax(0, 1fr)`, the conversation keeps the 56.01rem fill rules, `.dleft` shows as a rail: portrait, then icon-only
   nav buttons with a tooltip (title) and their words for a screen reader, Files, and a back-to-agents control.
2. The consolidated view's chevron (find its markup first; reuse it, do not draw a second) toggles `.drail-open`: `.dleft` at its
   full width, absolute over `.dsecs`, scrolling inside itself; Escape, the chevron, a click on the conversation or a nav button
   close it; focus returns to the chevron; it is not remembered.
3. A wide window is byte-for-byte as today. `#d-qask`, notices, the reply strip and the working row (#9474) stay in the conversation.
4. Checks: a new browser check (widths 1400, 1000, 880, 760, 640; light and dark; Chromium and WebKit; rail, tooltips, overlay,
   Escape, focus, no page scroll, the composer on screen), design shots wide, medium and narrow, both gates; hosted runner for the runs.

## Decided
- Below 40rem on a touch screen is unchanged: the card is about a desktop window beside others, and #718 was designed for phones.
- Weakest premise: that the desktop app's window can be made narrower than 40rem at all (not checked).

## The chevron (found 13:57)
`#rail-agents-fold` (web/index.html ~21524): a `.fold` button, `data-fold="a"`, aria-label "Fold the agents column", aria-expanded;
its twin for projects is in `#rail-projects` (~17721). Reuse the `.fold` class and its glyph; look up its click handler by `data-fold`.

## More, read 14:20
- The agent page has its own fold already: `#my-agents` (`.myagents`, kosmos#8303), chevron `#my-agents-fold` (`class="fold"`,
  &lsaquo;, aria-expanded, aria-controls). Josh's "agents column on the far left" is this; reuse its `.fold` look for the rail's.
- Back control: `#detail-back` (`.back`, "All agents"), a direct child of `#panel-detail` above `.dbody`; the 56.01rem block takes it
  out of the flow (~3803). Nav buttons: `data-go` talk, profile, model, swarm (hidden unless a swarm). Files is NOT a nav button:
  `#d-files` in `.dleft` with `#d-files-all` (View All, hidden when no files), so the rail needs its own Files icon that presses it.
- The nav's dots (`data-dot`) and swarm colours must still show on the icons; labels (`.dnav-lab`) become tooltip + accessible name.
- No minimum window size found for the desktop app by grep (macOS, Windows): treat narrower than 40rem as reachable, and check.
- Narrow rules that must not apply in the rail's range: the 56rem block's `.dbody` column, `#panel-detail ... { height: auto }`,
  the box's 100vh height and `.snav { flex-direction: row }` (3982-4010). The 56.01rem fill block (3757-3805) should apply instead:
  the cleanest change is to move both blocks' breakpoint for `#panel-detail` only, and keep `#panel-settings` at 56rem.
- render-talk-fill-2622 A2b/A2d/A2e/A2f pin today's stacked layout and will need updating with the reason.
