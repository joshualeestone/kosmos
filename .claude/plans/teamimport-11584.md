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
- `NewAgentView.dropImported()`: when the draft came from an import, calls it, clears `fromImport` and the undone-pick
  sentence, and gives back the person's provider, then `settlePicker()`.
- `NewAgentPicker.ImportPick` (review 3, so it can be tested): a file that names a provider replaces the person's own and
  keeps it; a hand pick (`pick(_:)`) makes the pick the person's again, and it then stays; leaving gives back what was
  there before the first import; a second file with no provider gives it back too rather than keeping the first file's
  (reviews 1 and 2). A provider the board no longer offers is put back by `settlePicker()`, with its sentence.
- The three ways out of an import all call it: `choose(_:)` and `addMarketAgent` (which each did this inline, the first
  also clearing the role key) and now `startMarketTeam`.

Decided: one helper for all three, as the round 21 reviewer suggested, so a fourth path cannot miss part of it. Rejected:
clearing in `startMarketTeam` only, which leaves three copies to drift. `addMarketAgent` now also clears the role key
before setting it, which changes nothing it reads.

## Tests

- ios/LogicTests/market (run-market.sh, in ios.yml, which compiles NewAgentLogic and NewAgentPicker): `dropImported`
  clears the file's fields and keeps the model, helpers and cap; `ImportPick` for the six sequences above.
- Not covered: the call itself. The logic test guards what is dropped, not that `startMarketTeam` drops it; removing
  that call would pass every test (review 1). A UI test of import, back, team needs a board that answers the scan with
  a file. Nothing here compiles Swift; CI's logic job runs the test.
- Left as it is: once a team has a made member, `settlePicker()` holds (the team's choice is fixed), so `provider` may
  still hold the file's value; the team reads its own choice then, so nothing shows it.

## Weakest premise

That the provider should go back to what the person had once the import is left. A person who imported a file for its provider
and then chose a team may have wanted to keep it; the desktop's flow is the reference, and its role path already drops
it (`addMarketAgent`, before this change).
