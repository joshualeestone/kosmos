# plusline-11618: Add on a Kosmos+ team without Kosmos+ says why, in one line

Card: kosmos#11618. #10414 asked: "Add, for someone without it, says that in one line and opens Settings at the
Kosmos+ section." The second half shipped; the one line never showed, because the shipped page always has plusLead
and the mk-team-msg line is only for a page without it.

## Change
- web/index.html: a `<p id="plus-from" role="status" aria-live="polite">` at the top of the Kosmos+ section (before
  the device requests), always in the page and empty. plusLead(name) lands as before, then fills it with "<Name>
  comes with Kosmos+." (or "This team comes with Kosmos+." with no name). plusFromClear() empties it; settingsGo calls
  it on every arrival and showTab on every tab other than Settings, so the line belongs to that one arrival.
- Both callers pass the name: the marketplace Add (marketName(t)) and guided setup's Kosmos+ refusal (marketEntry).
- Free teams are unchanged: the Kosmos+ gate in the Add handler comes before plusLead.

## Decided
- One line, no Back link and no explainer box (absolute simplification, Josh 12-17; the card's smallest fix).
- Inherits the section's own text colour, so it reads on both the navy skin and the in-app board ground.

## Tests
- web.plusfrom-11618.test.js (new), web.pluslead-10414.test.js (document stub added).
- docs/browser-checks/render-marketplace-10403.js: the line on arrival, gone after another section, back on a second
  Add, gone after leaving Settings and coming back.


## After CI (12-21, missed 0.8.70)

CI's render-plus-signin-3478 failed on this branch and passes on main: Settings sections (.dsec) are flex columns with
an 18px gap, so the empty line still took a gap slot and moved the centred sign-in card 9px. While empty the line is
now position: absolute, out of the flex flow but still rendered, so its role=status region stays live (display: none
was tried first and rejected for that reason). Entering sign-in (plusSiEnter) clears the line, since the sign-in card
is centred on the pill column and a shown line above it would move it. Checked locally: render-plus-signin-3478 and
render-marketplace-10403.
