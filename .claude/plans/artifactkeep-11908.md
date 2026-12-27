# artifactkeep-11908: keep iPhone result bundles 3 days (kosmos#11908)

## Finished looks like

New iPhone CI runs upload ui-result, uikit-result, ui-result-flaky, uikit-result-flaky (ios.yml), duopanes
(ios-duo.yml) and oldest-result, oldest-result-flaky (ios-oldest.yml) with a 3-day retention, so their share of the account's Actions storage falls as older ones expire.
design-shots stays at 14 days. No existing artifact is deleted by hand.

## Changes

- .github/workflows/ios.yml: retention-days 7 to 3 on the four result-bundle uploads (ui-result, ui-result-flaky,
  uikit-result, uikit-result-flaky), with one comment naming the card.
- .github/workflows/ios-duo.yml: retention-days 14 to 3 on the duopanes upload.
- .github/workflows/ios-oldest.yml: retention-days 7 to 3 on oldest-result and oldest-result-flaky (the same bundles
  for the oldest iOS; the flaky one is part of kosmos#11890 too).

## Decisions

- Not "upload only on failure": ui-result, uikit-result and oldest-result already upload only on failure, and duopanes on failure or cancel (their `if:` lines).
  The flaky twins upload on GREEN runs on purpose (kosmos#11890: a check that passed only on its retry keeps its first
  try's recording), so failure-only would end that card's evidence. Shortening retention is the lever left.
- 3 days, not the card's 2: a failure late on a Friday is still there on Monday.
- Measured before changing (the card's weakest premise): across the cards and PRs that name these artifacts, every
  reader of ui-result / uikit-result read a FAILED run's bundle, on the day or within a few days. Only one artifact
  URL is linked from any card at all, and it is a design-shots artifact. The one reader of green-run bundles is
  kosmos#11890 (Mona Lisa), via the -flaky twins; she is told the keep is now 3 days.
- ui-products (the largest group) already keeps 3 days; left alone.

## Weakest premise

That nobody needs a result bundle more than 3 days after its run. The cards searched say so, but a person reading a
run a week later would now find it gone. What would change my mind: a card showing a bundle read after day 3.
