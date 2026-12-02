# #9608 part 2a: no navy Kosmos+ header anywhere in the app

Josh, 2026-12-01 09:53 (card #9608): at about 611 px his desktop window showed "this blue Kosmos Plus header that we
don't actually use anywhere. That pretty much shouldn't be anywhere inside of the app". Read on main: the header is the
Kosmos+ bar (#3837 F, #4823), drawn when the board is reached through a Kosmos+ address (`kplusRemote()`), and the
whole header at the board's phone width (40rem). #9101 and #9103 already put the bar and its phone menu on the board's
own ground and ink, but only inside the iPhone app (`html.kapptabs`); a browser and the desktop app kept navy.

## Change
- `.kplus-bar`: the board's ground (`--k-bg`), ink (`--k-ink`) and rule (`--k-rule`) instead of navy; at phone width a
  hairline inside the 48 px, as the app bar has it. The menu button and its focus ring are ink.
- The phone menu (`#pnav`): #9103's ground-and-ink rules, scoped from `html.kapptabs` to `html.kremote` (every view
  through Kosmos+; the iPhone app also has it). Same specificity, so their order still decides as before.
  The menu level's focus ring is --k-ink-2 everywhere, the iPhone app included (it was --k-rule, about 1.2:1).
- Stale comments that said a browser keeps navy now say otherwise.

## What the menu offers (unchanged, only recoloured)
Agents, Projects, Tasks, Settings, Appearance (Light, Dark), Switch Computers, Log out.

## Not changed (listed, as the card asks)
- Settings > Kosmos+ (`body.plus-active`): a whole-page navy skin in a browser (#9103 removed it in the app). Left as
  it is (Splinter 12-01 10:04): Josh named the header, and there is no app-wide no-blue rule (Josh 11-30, #9475).
- A sign-in card's gradient (about line 12712). Not the header.
- On Settings > Kosmos+ in a browser, `body.plus-active` sets the page's colour tokens on body, so the bar and the menu
  drawn over that page take its navy too (review 1). They follow the page skin there, which stays (Splinter 12-01).
- The KOSMOS+ mark (gold dots) is now drawn on a light ground in a browser and the desktop app, at about 2:1 and 14 px
  (review 1). A logo is exempt from the contrast rule; its look in light is for the design review (shots on the card).
- Part 2b (the rail at every desktop width) is its own change.

## Tests
- web.nonavy-9608.test.js: the bar's rule has no navy and takes ground and ink; the button and ring are ink; the menu
  ground is scoped to html.kremote.
- The #9103 scope guard holds html.kremote rules (the phone menu only) to the same full scoping (with a planted
  control); web.nonavy-9608.test.js pins every menu colour rule on html.kremote and none on html.kapptabs alone; the phone menu's
  level focus ring is --k-ink-2 (--k-rule was about 1.2:1 on the ground).
- web.plusnavy-9103.test.js: its override guard also counts html.kremote rules (kosmos#9608); the mutant that removes
  the menu's ground fails it.
- docs/browser-checks/render-mobilenav-4823.js: H1 and M1 now expect the board's own ground (read off a --k-bg probe)
  and not navy, light and dark.

## Measured
- On 5d9ae9a7e6 (web/index.html changed only in comments after it): render-mobilenav-4823.js (H1 the bar and M1 the menu on the --k-bg
  probe, not navy, light and dark), render-plus-bar-3837.js, render-apptabs-6846.js and render-whatsnew-phone-7839.js all
  exit 0; yarn test:pre-pr 4251 pass, 0 fail.

## Design review (Mona Lisa, 12-01 12:59): approved as is
Shots at 1a6caca350 with --remote (10). The gold mark on light measures 1.86 to 2.47:1 and is kept (the exact logo, the
09-16 ruling, logotypes are exempt); the blue "+" is kept. Raised for Josh on the card, not filled: no light-ground
version of the mark exists in the pack.
