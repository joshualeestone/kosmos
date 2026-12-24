# draftgone-11823: the unsent-draft dismiss test waits for the screen, not the accessibility tree (kosmos#11823)

## The card
UnsentDraftUITests.testDismissTakesTheDraftAway went red on #11795 (run 51514399119, job 159206770720), twice: "Asynchronous
wait failed: Exceeded timeout of 10 seconds ... Expect predicate `exists == 0` for object StaticText (First Match)". That is
the wait for the draft's band to go after Dismiss. Mona Lisa read the test's recording: the draft left the screen within a
second; the query still found the band for 10 s after. #11795 touches neither the sample dismiss (BoardClient.dismissDraft,
in memory) nor chatEpoch, and the test passed on that PR's base. Not yet seen on main.

## Finished looks like
- The test waits up to 20 s for the band to be gone from the screen: no longer existing, OR no longer hittable (a copy the
  tree keeps for a moment off screen is not on the screen). The screenshot comes before the check, so a red run has it.
- A control before the tap waits (10 s) for the band to be on screen and hittable. It shows the band was on screen, not
  that the dismiss caused what follows: not hittable also covers the band scrolled away or covered. The wait shows only
  that the row left the screen.
- The fresh read (back to Agents, open Dana again, band absent) is unchanged: that is the check that the dismiss stuck.
- One hosted run of the sample-board UI tests green on this PR, with the test passing; the run's other tests unaffected.

## Rejected
- waitForNonExistence alone (the card's first idea): it is the same "exists" wait under another name, so the lag the
  recording shows would time it out the same way; only the timeout would differ.
- Query the draft row by an identifier: the band's text is what the test can name today; adding an identifier to the app
  for a test-side lag changes product code for no user-visible reason.
- A longer timeout only: hides a lag of any length, and says nothing about what the screen showed.

## Weakest premise
- That the lingering band is off screen (not hittable) rather than still drawn. The recording says the screen dropped it;
  if the tree's copy reports hittable, this still times out, and the screenshot taken before the check shows which.
- The race in the wait: isHittable is asked only after exists reads true, but the band can vanish between the two reads,
  and hittability asked of a gone element may record a failure (from memory, not measured). The window is two queries
  wide; if a run shows it, the next step is a wait on "exists" first and hittable only while it holds.
- isHittable asked of the very element the card says is stale (in the tree, off the screen) may record "Failed to
  determine hittability" instead of returning false (from memory, not measured). A red run with that message means this
  premise failed, not the dismiss; the next step would be to judge "off screen" another way (its frame against the
  window's, which has the same open question). Kept because the repo asks isHittable of scrolled-off rows elsewhere.
- Not reproduced: the slow runner cannot be summoned, so a green run shows the new wait passes where the old one passed,
  not that it passes where the old one failed. The control (hittable before the tap) at least shows the new check can fail.

## Steps
1. UnsentDraftUITests.swift: the waited control, the off-screen wait at 20 s via XCTWaiter with standalone block-predicate
   XCTNSPredicateExpectations (the repo's pattern, ComposerSendUITests), the shot before the assertion. Written; the hosted run is outstanding.
2. Review loop, validation, draft PR, hosted run; then out of draft to Baron's pool.
