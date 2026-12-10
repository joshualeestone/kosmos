# snavtall-10686: render-snav-head-4979 windows fit the 14-pill Settings nav

Card: kosmos#10686. #10621 added the 14th Settings pill; three of the check's windows no longer fit the nav, so the page
set snav-loose (static nav, as designed) and the check's sticky arms went red: 40 FAIL on main d90d34b51e (Baron's
measurement), blocking the 0.8.56 cut (gated.txt).

## Finished looks like

The check passes alone on current main with the 14-pill nav, with the same PASS count it had before #10621 (157), and
the product is untouched.

## Change (the check only)

- TALL 660 -> 760 (the tall window every sticky arm uses, and the header +40/+100 and resize arms).
- The floating-notice arm 900x740 -> 900x840 (notice 90px on top of the nav).
- The consolidated-view arms 1000/1280 x 600 -> x 700 (the panel's own scroll box).
- The header +100px arm becomes +140px (TALL rose by 100, so +100 fit again: need 645 at 1200 wide + 100 = 745 <= 760),
  and it now asserts the nav went static instead of accepting either outcome (review 1).
- The header comment's window sizes follow, with the measured need (645px at 1200, 671px at 900).

## Decided

- Raise the heights by 100 (about two pills of room) rather than derive them from the nav: the fix is due before the
  cut, and a measured constant is reviewable at a glance. Rejected for now: deriving the height in a probe page,
  which needs a second page per arm. Weakest premise: that two pills of room is enough until the next Settings
  section; the next one past that reds this check the same way, and this plan names the fix.
- The short-window arms (1200x480, 900x520) are unchanged: they still cover the nav that does not fit. If the nav ever
  gets shorter, the +140 arm's static assertion reds rather than going vacuous.

## Checked

- After review 1: rc 0, 157 PASS, 0 FAIL. Mutation: TALL 800 (the nav fits under a +140 header) reds the +140 arm on
  both engines (4 FAIL), so it can fail; restored.

- render-snav-head-4979 alone, headless, this branch on main d90d34b51e: rc 0, 157 PASS, 0 FAIL (main: rc 1, 117 PASS,
  40 FAIL). With TALL alone raised, 8 FAIL remained, all in the notice and consolidated arms, also red on main.
