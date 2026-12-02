# #9608 part 2b: the icon rail stays at every desktop width

Josh, 2026-12-01 (card #9608): his desktop app at about 611 px took the phone layout (the KOSMOS+ bar as the whole
header, no rail). He asked that the left icon rail stay at every desktop width. Parts 1 (title truncates,
titletrunc-9608) and 2a (no navy, nonavy-9608) are separate PRs.

## Measured / read (main c3d8c8d297)
- The desktop app (native-app/main.swift `buildWindow()`) opens 1200x800, resizable, with no minSize or
  contentMinSize: a desktop window can be any width. So width alone cannot tell a phone (card comment 12-01 12:3x).
- The phone width 40rem appears in 27 @media rules in web/index.html and in PNAV_PHONE_MQ (JS, used at 4 sites).
  The rail (#9499) is `(min-width: 40.01rem) and (max-width: 56rem)` with hover/orientation/height arms.
- 54 of 447 browser checks set a viewport under 640 px with no hasTouch/isMobile. Playwright's default pointer
  is fine and hover-capable, so they would take the desktop layout under a pointer rule. mobile-shots.js already
  sets hasTouch (and isMobile in Chromium) for its phone sizes.

- Step 1 measured (12:53, Playwright, 393 px): a plain page reports hover: hover and pointer: fine in Chromium AND
  WebKit; with hasTouch (and hasTouch + isMobile in Chromium) both report hover: none, pointer: coarse,
  any-pointer: coarse. So the weakest premise below holds: a check emulates a phone by adding hasTouch, in either
  engine, and a width-only check is, under the new rule, a narrow DESKTOP window.

## Decision
- Phone = narrow AND not a fine hover pointer: `(max-width: 40rem) and (hover: none)`, `(max-width: 40rem) and
  (pointer: coarse)`, plus today's sideways-touch arm. A narrow window with `(hover: hover) and (pointer: fine)`
  (the PRIMARY pointer, per Splinter; not any-pointer) keeps the desktop layout with the rail.
- One source for the phone query: PNAV_PHONE_MQ's string and the CSS arms, pinned equal by a unit test.
- Which of the 27 rules are "phone layout" (switch to the phone query) and which are only "narrow" (tap sizes,
  one-column grids, which are right for a narrow desktop window too) is decided rule by rule in this plan before
  editing. Default: layout switches move to the phone query; size tweaks stay on width.
- Rejected: a contentMinSize of 40rem in the Mac app (fixes the app only; a browser window and Kosmos+ in a
  browser can be as narrow), and any-pointer (a touch laptop with a mouse would read as a phone).

## Weakest premise
That Playwright's touch emulation reports `(pointer: coarse)` / `(hover: none)` in both engines. If WebKit's
hasTouch does not, phone checks in WebKit would need another way to emulate a phone.

## Steps
1. Measure, through the heavy queue: in Chromium and WebKit, the matchMedia answers for hover/pointer with
   (a) a plain 393 px page, (b) hasTouch, (c) hasTouch + isMobile (Chromium). Also the rail at 320 and 360 px with
   a fine pointer (cramped?).
2. Classify the 27 rules and the 4 PNAV_PHONE_MQ sites; write the table here.
3. Build; update the 54 width-only phone checks to set hasTouch (or confirm each is about a narrow desktop).
4. Unit test pinning the phone query in CSS and JS; a browser check: 611 px fine pointer has the rail, 393 px
   touch has the phone layout, iPad-size touch (coarse) has the rail above 40rem and the phone layout below.
5. Review loop (cap 8), focused validation, proof, PR after 0.8.41 is pinned and parts 1 and 2a are in.

## Step 2: the rules, classified (read on main c3d8c8d297; line numbers are that tree's)
Move to the touch-only phone query, in three groups that must move together:
1. Phone header and menu: CSS 1692 (html.kremote: the Kosmos+ bar becomes the whole header; this is what Josh saw at
   611 px), the PNAV_PHONE_MQ change listener (23074, pnavClose + boardPhoneView), wnOnPhone (51619).
2. Phone board: CSS 13134 (kremote toolbar: stats hidden, phone rows, grid button hidden), its floor 1474, and
   boardPhoneView (23137).
3. Phone chat: CSS 12869 (#718 chat-first shell), 11787 (new look .dleft, "same condition as its layout block"), 1479
   (#conn gap), PHONE_WIDTH in the visualViewport script (49635: a HARD-CODED copy of the phone query, a fifth site),
   AND the rail rule 4034 with its drailSet matchMedia string 58108 gaining `(max-width: 40rem) and (hover: hover) and
   (pointer: fine)`. Without the rail arm a narrow desktop would fall to the stacked 56rem agent page (3995).
Stay on width (NARROW, right for a narrow desktop window too): 840, 1941 with 2333, 2133, 2214, 2234, 2363, 2967, 4102
with 11708/11701 and JS 49701, 4651, 7204, 7400, 10607, 12836; JS ROOM_HINT_MQ 23165, the Add menu 90981.
Stay on width (TOUCH sizes, harmless on a desktop, measured by width-only checks render-frame-phone-718 /
render-dm-phone-718 / render-settings-nav): 2776, 7123, 8375, 11014, 12668. 8217 is already `and (hover: none)`.
The phone query gains a third arm `(max-width: 40rem) and (pointer: none)` so the phone and rail queries are exact
complements below 40rem.
Out of scope, recorded: the project room's own 30rem phone breakpoint (PJ_PHONE_MQ 82247, CSS 3012/7878/12070), the
720/600/640 px size rules, and the streak pill's (min-width: 601px). All read as size/wrapping, except PJ_PHONE_MQ,
which swaps the room's columns under 480 px on any device: a follow-up card if a narrow desktop room proves cramped.
Classification by a subagent reading every rule; the three groups were spot-read by me before building.

## Step 3 and 4: measured (12-01)
- The 33 width-only checks that touch the moved rules, on f91a8936ad: 23 green, 10 red. The same 10 on the base
  c3d8c8d297 (control): 6 red there too (community-ready-5958, device-signed-out-401-718, login-expiry-3532,
  org-first-ring-6196, org-lanes-4472, update-toast), so not this branch's. The other 4 had phone arms with no touch:
  plus-bar-3837 P8, file-dlbutton-7952 P1, allagents-4812 S3, whatsnew-phone-7839 (iPhone app and Android arms) now
  set hasTouch; all 4 green on e3578ed8ba. whatsnew's "on the computer" 393 px arm keeps a mouse.
- New render-railkeep-9608.js (Chromium, WebKit): the rail at 611 and 360 px with a mouse and on an iPad (820, touch),
  none on a touch phone (393, 611). Two markers tried first were constant in the file:// harness (the body is a full
  height column at every width; no Kosmos+ bar is built at a file:// address) and are recorded only. New P9 in
  render-plus-bar-3837 (a real remote address): a 611 px window with a mouse is not the 48 px phone header.
- On 7b1809c8e8: both green (plus-bar 15/15). With the phone query and the rail query reverted to their width-only
  forms: railkeep red on the 611 and 360 px mouse arms in both engines, plus-bar red on P9; index.html restored.

## Cross-branch, at rebase
Part 1 (#9632) writes its shrink query as the exact complement of the width-only phone query. Once this branch is in,
that query must also take the below-40rem mouse arm, or a narrow mouse window loses the title's shrink order.
Whichever of the two merges second carries that edit.

## Review 1 (5 findings fixed) and the wide run
- Review 1 found the 33-check set incomplete (it left out any file that set hasTouch anywhere, so mixed files with a
  touchless phone arm were skipped): dm-chatfirst-718, agent-rail-9499 (R6 at 500 px, plus R7 with a mouse),
  agent-nav (420 px), detail-header-1841 (412 px) fixed; the new check asserts the phone Talk header (the name at 18 px)
  both ways; the unit test pins the exact below-40rem arms; five comments updated.
- Then every check with a width of 640 px or less, 83 files, on 70b85769b5: 67 green; 3 red from this change, fixed and
  green on d80b6a7076 (agent-nav's phone page now opens the Terminal section the wide arm measured, since Talk folds the
  nav on a phone on purpose; convmode-5624 C21b turns Chromium touch on for its 375 px phone arm; profile-field-widths-2697
  the same for its 412 px arm); 13 red on the base c3d8c8d297 too (6 named above, and 7 whose own server refused the
  connection before any page: heavy-9217, org-reduced-motion, reboot-note-5359, restart-line-7411, streak-6160,
  theme-toggle, token-usage-2617), so not this branch's.
- Accepted: a 375 px window with a mouse keeps the rail, and the direct conversation's toggle may wrap under its search
  there (about 255 px for the conversation). Cosmetic, at a width a desktop window rarely reaches.

## Review 2: no blocker, no warning; nits fixed
agent-rail's new arm renamed R8 (R7 existed); plus-bar P9 also asserts the desktop header still has a way around (the
K mark, the tabs or the menu button); profile-field-widths' touch arm asserts the pointer is coarse, as convmode C21b
does; two comments updated. Accepted: below about 320 px with a mouse nothing measures the conversation column (the
Mac app sets no minimum); if it is ever reported, a contentMinSize floor in the app, or a rail width floor, closes it.
