# modlook-9738: a module tile shows its own icon (kosmos#9738)

## Problem
On staging 0.8.56 every marketplace module shows the same plain square icon (Mona Lisa, #9738, 12-11 01:47).
`teamseed.list()` gives a team the look of its catalogue heading (`groupLooks`), but the loop that adds modules never
sets one, so `marketIcon()` in web/index.html falls to `MARKET_ICON_PLAIN`.

## Call
Each module carries its own look: `look: { icon, colour }` on its module.json in kosmos-catalogue (same names as
group-looks.json, checked by build.js there, separate PR). The board passes it on.
Rejected: one shared look for all modules (Josh 12-03: items should not look the same).

## Change (this repo)
- engine/teamseed.js: `lookOf(l)` is the one check for a look (both names shaped like names; only icon and colour
  copied); `lookFor` uses it for a heading; `moduleAsTeam` keeps the module's `look` when present; `list()` adds
  `look` to a module's tile only when `lookOf` accepts it (checked once, in `moduleAsTeam`). Malformed or missing: no
  look, the plain square. One exception, by design: a template or comment marker in the look falls under the
  catalogue's whole-entry marker rule, which leaves the module out as it does for a marker anywhere in its entry.
- No web/ change: `marketTile` already draws `t.look`.

## Compatibility
- Served boards (0.8.56): `moduleProblem` refuses no unknown field, so a catalogue carrying `look` loads; they keep
  the plain square.
- A catalogue without `look`: unchanged list (test CONTROL).

## Tests
engine/catalogue.modules-10432.test.js: new test (good look reaches the tile, extra fields not copied, six malformed
shapes give none and never drop the module, CONTROL no look). Mutant: removing the module look line fails it (17/1).

## Weakest premise
That a module sharing an icon with a team heading does not confuse on the page. Design shot after the catalogue PR.

## Review round 1 (Opus)
No BLOCKER or MAJOR. Page safety clean (marketIcon draws only names on its own lists; an unknown name is the plain
square). MINOR: a marker in the look leaves the module out (whole-entry rule): kept as the safe direction, wording and
test corrected. NITs: the look is checked once in moduleAsTeam, so no unchecked look rides on the module object; the
array guard that could never fire is gone.

## Review round 2 (Sonnet): converged
No BLOCKER, MAJOR or MINOR. Checked: every path after moduleAsTeam (only list() puts a look on the page), lookOf called
twice cannot disagree (now once), lookFor unchanged for team headings, modules drawn in their own section so a module
cannot take a heading's look. NITs taken: a look name is at most 40 characters (team headings too, through lookOf); a
marker in the colour is tested as well as in the icon. Mutant on the cap killed.
