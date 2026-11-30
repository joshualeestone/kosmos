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

## Decided while building (2026-11-30)
- At 40rem and below nothing changes, mouse or touch: the page already has a full-height compact layout there, so the card's
  stacking does not happen. An earlier thought of extending the rail to narrow mouse windows was dropped for that reason, and
  render-talk-fill-2622's 500 px cases stay as they are.
- A phone turned sideways (hover: none, landscape, 30rem high or less, up to 56rem wide) keeps the phone layout. The first draft's
  range covered it, so both layouts applied at once; the range now excludes it. Its check must include one such window.
- Weakest premise: touch tablets between 40rem and 56rem get the rail too. Not seen on one yet.

## Review 1 (blind, 2026-11-30 17:00, on 879df6b5e7): 1 BLOCKER, 4 MAJOR, 7 MINOR
1. BLOCKER render-dm-chatfirst-718 (800x1000: page scrolls, DM button over 60 px) and render-dm-sideways-3969 (800x400 mouse: the back link) pin the old layout; update both with the reason.
2. MAJOR start, sign in again, link lost, token, reply channel and the state are hidden in the rail with nothing pointing at them.
3. MAJOR `.snav` unscoped: Settings' own nav (#s-nav) became one column. Delete the rule.
4. MAJOR the memory ring and badge keep their full size round the 40 px avatar.
5. MAJOR View All, the header, and opening another agent leave the panel open.
6. MINOR Back always says All agents; it can go to a project.
7. MINOR Escape takes the key from the burger, world and user menus and the guide; no input-method test.
8. MINOR the keyboard can go under the open panel.
9. MINOR name size and swarm cluster are measured while hidden, stale on open.
10. MINOR banner gaps (#askcard, #conn) missing; guess: portrait tablet keyboard.
11. MINOR the swarm's state is colour only in the rail.
12. MINOR Escape-focus and name assertions cannot fail; no ring, dark, swarm, recovery, Settings or leaving-with-it-open cases.

## Review 2 (blind, 2026-11-30 17:46, on f0238f699a): 2 BLOCKER, 0 MAJOR, 6 MINOR, 2 NIT, all FIXED
BLOCKERs: web.settings-width and web.agent-head-5551 pinned markup this changed (the id dropped; the stub and its expectations
extended). MINORs: the swarm picture is measured again on closing; the dot no longer shows for a reply channel; the state shows in
the rail; real colour tokens; the new look's column rules do not reach the rail; View All, Sign in again and another agent, dark and
the new look are now asserted. NITs: labels and comments. Not done: the new look's own Back on Talk beside the rail's; a swarm arm in
the check; the portrait tablet keyboard (a guess in both reviews, not measured).
