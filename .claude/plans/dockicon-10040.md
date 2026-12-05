# dockicon-10040: the Kosmos icon stays inside its tile in the Mac first-run dock drawing

Card: kosmos#10040 (claimed:raiden). Built by Raiden on Mortals, 2026-12-05. Found by Homer while building #10010.

## The defect, as measured

On main (`origin/main` at this branch's base), in the first-run success screen's Mac dock drawing, the Kosmos icon
measures 42x42 inside its 40x40 tile, in all six theme cases (light and dark, in Settings and by the system, and each
chosen against the other system scheme). `#firstrun .fc-k` (the header icon, 42px) outranks the tile's class-only
`.s7-app.s7-k .fc-k` (40px): an id beats classes.

## Finished means

The dock icon is 40x40 inside its 40px tile in every theme case, pinned by a gated browser check with a control that
puts the old size back and fails.

## What changed

- `web/index.html`: the tile rule is now `#firstrun .s7-app.s7-k .fc-k`, the same fix #10010 made for the Windows
  taskbar tile. The dock is drawn only inside `#firstrun` (one `.s7-dock` in the page), so nothing outside it loses
  the rule.
- `docs/browser-checks/render-dockicon-10040.js`: hermetic (file://) check, six theme cases (tile 40x40, icon 40x40
  and inside it), and a control that rebuilds main's cascade in the page (the tile rule renamed back to class-only), so
  the cause is proved on every run, not only by a one-time run on main.
- `docs/browser-checks/gated.txt` and `README.md`: registered.

## Decided, and rejected

- Chosen: raise the tile rule's specificity with `#firstrun`, as #10010 did. Rejected: lowering the header rule
  (`#firstrun .fc-k`) to a class: it would change the header icon's cascade against other first-run rules for a 2px
  fix, and the two lanes would then fix one bug two ways.
- A small check of its own rather than extending render-runmark-10010.js: that check is on an open branch (#10010, no
  PR yet), and the two cards land independently.
- The Windows taskbar tile has the same defect on main; it is #10010's, already fixed on its branch the same way
  (`#firstrun .s7-tapp.s7-tk .fc-k`), so this card leaves it. The two branches merge cleanly (git merge-tree): this
  README row sits beside render-dmchoices-5406 so it does not land on the line #10010's row does.

## Weakest part, named

Measured in Chromium only (the check's engine). The cascade is plain CSS specificity, so WebKit is expected to agree,
but it was not run here. What would change my mind: a WebKit run showing a different size.

## Validation

- `render-dockicon-10040.js` on main's code: the icon is 42x42 in a 40x40 tile in all six cases (the inside-tile arm
  fails in each). With the fix: ALL PASS (inside the tile and exactly 40x40), and the control still fails as it must.
- `tools.browser-checks-wired.test.js` and `web.theme.test.js`: 24 pass, 0 fail.
