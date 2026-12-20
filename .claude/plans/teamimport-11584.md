# teamimport-11584: a team chosen after an import does not keep the import's name, words or provider

Card: kosmos#11584. Stacked on #11547 (branch marketphone-11471), whose marketplace code it fixes, so its PR opens
once #11547 has merged and this branch is rebased onto main.

## The fault

In New agent's marketplace (#11547) the person can open Import existing agent, press Add to Kosmos on a file, go back
to the store and choose a team. `startMarketTeam` did not drop what `useImported` filled in, so the team screen opened
with the file's provider still counted as the person's own pick (`providerTouched`) and the draft's name, title and
words still the file's. Found by review round 21 on #11547. Mona Lisa (m17052): fix this one before the marketplace is
switched on for people.

## The change

- `NewAgent.dropImported(_:)` (NewAgentLogic.swift): clears the draft's name, title, both instruction boxes, the full
  editor flag and the role key. The model, helpers and spending cap are the person's own and stay.
- `NewAgentView.dropImported()`: when the draft came from an import, calls it, clears `fromImport`, and stops counting
  the provider as the person's pick (`providerTouched = false`, `pickGoneWhy = nil`, `settlePicker()`).
- The three ways out of an import all call it: `choose(_:)` and `addMarketAgent` (which each did this inline, the first
  also clearing the role key) and now `startMarketTeam`.

Decided: one helper for all three, as the round 21 reviewer suggested, so a fourth path cannot miss part of it. Rejected:
clearing in `startMarketTeam` only, which leaves three copies to drift. `addMarketAgent` now also clears the role key
before setting it, which changes nothing it reads.

## Tests

- ios/LogicTests/market (run-market.sh, in ios.yml): `dropImported` clears the file's fields and keeps the model,
  helpers and cap.
- Not covered by a UI test: the import, back, team path needs a board that answers the scan with a file. Nothing here
  compiles Swift; CI's logic job runs the test.

## Weakest premise

That the provider should go back to the default once the import is left. A person who imported a file for its provider
and then chose a team may have wanted to keep it; the desktop's flow is the reference, and its role path already drops
it (`addMarketAgent`, before this change).
