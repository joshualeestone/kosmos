# textsize-9468: Settings > Text Size, for the whole app

Card: kosmos#9468 (Josh 2026-11-30). A control with a live preview, minus, plus, Reset and Save; five steps, 87.5 to 137.5.

## Change
- engine/textsize.js: the steps, validity, and the stored size (anything that is not a step reads as the default).
- server.js /api/settings: `textSize` on GET and POST, merged like the other settings.
- web/index.html: the root font is 100% times --text-scale. The --text-* tokens and the px text a person reads moved to rem,
  same size at the default where the browser's own size is 16px (they now follow a person's browser setting, as the rem
  text always did). Phone fields are max(16px, 1rem), so iOS never zooms and they still grow. Text drawn in a fixed
  badge, avatar, chart or glyph button stays px. The head script applies this browser's copy before the first paint; the
  board's answer wins. The preview has its own --tsz, so nothing else moves until Save.
- The header tabs keep their height at every size (the underline stays on the header's edge).

## Decided
- One size per board: settings do not sync between computers. Per-person on one board would need accounts in settings.
- The preview's own bubble has a gold edge, not the app's blue tint (card: no blue).
- A board too old to have the setting: the page goes back to the default and the section says why.

## Rejected
CSS zoom (scales images and breaks code that measures); per-component sizes; scaling text inside fixed boxes.

## Weakest premise
Fixed px heights around text hold at 137.5%. The shots at the largest step, desktop and phone, light and dark, flag 0 overflow;
they cover the screens people spend time on, not every dialog.

## Mutants (each red): 25 (10 before review 1, 6 after it, 5 after review 2; 4 more after review 4, 25 in all)

## Review round 1 (sonnet)
- WARNING, taken: an older board left a kept size with no way to change it.
- WARNING, recorded: per board, not per person (above).
- NITs taken: Reset's focus and its state during a save; the token values and the wiring are pinned.
- NITs not taken: the tab padding is exact for this line height (1rem, inherited), as the shots show; scroll-padding and the
  donut label are fixed on purpose; the wrapped-name alignment is this feature's (it shows only when a name wraps).

## Review round 2 (opus)
- BLOCKER, taken: the screenshot routes are in a try (#6022).
- WARNING, taken (measured by the reviewer): opening the section during a save lost it; the boot read gives way to the section.
- WARNING, taken: the Agents list row's minimums are px, so a window above the 56rem breakpoint never overflows.
- WARNING, taken: the recovery code field's height follows its text, and scrolls rather than hides a further line.
- NITs taken: first run's field on a phone, focus when + - or Save goes off, three untrue comments, the preview's own shot.
- NIT not taken: badges already in rem grow slightly inside their px boxes; cosmetic, and the shots show none clipped.

## Review round 3 (sonnet): NITs only, converged
- Taken: the preview follows the browser's own size; the field assertion reads the whole line.
- Not taken: opening the section again drops an unsaved choice (the preview is not a draft); a single-line task field's
  line height on a phone at 87.5%.

## Design review (Mona Lisa, 2026-11-30 09:32)
- Taken: the preview's agent bubble is the app's cream; names and the room's warning heading have a line height that grows
  (a margin keeps a one-line name's box as it was); Save is 44px; "100% (default)".
- The room opening scrolled was the screenshot tool (project-room scrolls its thread); the probe found the thread's 26rem
  floor pushing the composer below an 800px window at 137.5%, now min(26rem, max(416px, 52vh)), 416px at the default.
- Left: the archive link dropping before the title is cut; nothing under 11px at 87.5% (some sizes are 10px at the default).

## Review round 4 (opus): one WARNING, taken
- The list's new line height clipped names in the My Agents column by 1px at the default (that list has its own line
  height). The rule is the Agents list's alone now, and not the phone app's.
- NITs taken: the same for the phone app; the layout rules of the design review are pinned.

## Review round 5 (sonnet): NITs only, converged
- Taken: a refused save gives the focus back to Save. Not taken: one more settings read per page load; a scrollbar where the
  recovery code used to be cut.

## Browser checks (2026-11-30 10:59 to 11:25, head b7c64c6140, each alone, HEADED=0)
The surface gate names 48. 47 passed. render-newlook-4470 failed 3 of 347, one assertion: it pinned the Agents list name
button as centred in the current look. A wrapped name starts at the left on purpose here, so the assertion says left; rerun
after the change.

## After main moved (2026-11-30 15:3x)
PR CI went red on this branch's own guard: #8728's step-up dialog, new on main, had a phone field fixed at 16px. It is
max(16px, 1rem) now, and the dialog's 22px heading is 1.375rem, the same size at the default.

## CI's wide browser run (2026-11-30, head 42f8f2606a, 335 checks before its 2 h limit)
render-stepuphere-8728 passed. Two failed, neither among the 48 the surface gate names, both this branch's own:
- render-mobilenav-4823 lists the Settings sections by name; Text Size is in the list now.
- render-snav-head-4979: the twelfth pill makes the Settings nav 40px taller. Its fixed window heights were stale, and it
  showed a real edge: the fit test assumed 16px below the nav where the page leaves 64px, so at the page's end the first
  pill was pushed under the header (15px at 900x600; a click still reached it). The fit test counts that space now, so in such a window
  the nav scrolls with the page. The check reads the height it needs off the page and looks at the end too.
Cost: between 557px and 605px tall at 1200 wide the nav scrolls where it used to stick.
