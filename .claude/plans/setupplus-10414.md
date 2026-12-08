# setupplus-10414: a team that comes with Kosmos+ sends a computer without it to Settings first (kosmos#10414)

## Done when
A person on a computer without Kosmos+ who opens a workflow team (the Team step's Create, or the marketplace's Add)
lands on Settings' Kosmos+ section before any setup question, and nothing is asked of the board; with Kosmos+ the
same open still asks its questions.

## Change
- web/index.html `guidedSetupOpen`: after the team detail loads, `body.plus.have === false` ends the guided step
  (`GS = null`) and calls `plusLead()` (Settings, Kosmos+ section). The server's specs route (#10458) refuses the
  team anyway and keeps nothing; this saves answering questions for a team that cannot be added yet.
- docs/browser-checks/render-guidedsetup-10405.js: an arm with `remote.kosmosPlus = () => false` (restored in
  finally) asserting Settings and the Kosmos+ section visible, no question rows, the guided step hidden and 0 specs
  calls; the existing three-question arm stays as the CONTROL.

## Measured
- Without the fix the new arm fails (both engines); with it ALL PASSED. Re-run after the rebase onto main
  (#10458 merged): ALL PASSED.
- web.pluslead-10414.test.js: 2 of 2.

## Known, left
- A person without Kosmos+ sees "Loading the team..." for a moment before Settings (review NIT 1).
- No arm covers a team already being made (TC) when Kosmos+ is lost mid-flight; that path resumes, and a member's
  spec retry shows the 403's own message (review NIT 2).
