# draftgone-11823: the unsent-draft dismiss test waits for the screen, not the accessibility tree (kosmos#11823)

## The card
UnsentDraftUITests.testDismissTakesTheDraftAway went red on #11795 (run 51514399119, job 159206770720), twice: "Asynchronous
wait failed: Exceeded timeout of 10 seconds ... Expect predicate `exists == 0` for object StaticText (First Match)". That is
the wait for the draft's band to go after Dismiss. Mona Lisa read the test's recording: the draft left the screen within a
second; the query still found the band for 10 s after. #11795 touches neither the sample dismiss (BoardClient.dismissDraft,
in memory) nor chatEpoch, and the test passed on that PR's base. Not yet seen on main.

## Finished looks like
- The test waits up to 20 s for the band to be off the screen: read from one snapshot (try? snapshot(), which throws
  rather than failing when nothing matches), off the screen means gone, or a frame empty or outside the app's window.
  It must still be off the screen 2 s later, so a removal animation caught by one poll cannot pass it. The screenshot
  comes before the check, so a red run has it.
- A control before the tap waits (10 s) for the band to be on the screen by the same test. It shows the band was drawn,
  not that the dismiss caused what follows: off the screen also covers the band scrolled away.
- The fresh read (back to Agents, open Dana again, band absent) is unchanged: that is the check that the dismiss stuck.
- One hosted run of the sample-board UI tests green on this PR, with the test passing; the run's other tests unaffected.

## Rejected
- waitForNonExistence alone (the card's first idea): it is the same "exists" wait under another name, so the lag the
  recording shows would time it out the same way; only the timeout would differ.
- Query the draft row by an identifier: the band's text is what the test can name today; adding an identifier to the app
  for a test-side lag changes product code for no user-visible reason.
- A longer timeout only: hides a lag of any length, and says nothing about what the screen showed.

## Weakest premise
- That the lingering copy in the tree reports a frame off the screen (or empty). The recording says the screen dropped
  the row; if the tree's copy keeps its old frame, this still times out, and the screenshot taken before the check shows
  that the screen was clear. The next step then would be the row's identifier, or asking Mona Lisa's recording again.
- Not reproduced: the slow runner cannot be summoned, so a green run shows the new wait passes where the old one passed,
  not that it passes where the old one failed. The control (on the screen before the tap) shows the new check can fail.
- The in-chat check is looser than "gone from the tree": a chat that kept drawing the row off screen would pass it. The
  fresh read catches a dismiss that did not reach the store, not one that reached the store while the open chat kept a
  copy off screen.

## Steps
1. UnsentDraftUITests.swift: onScreen(_:_:) from one snapshot, the waited control, the off-screen wait at 20 s via
   XCTWaiter with standalone block-predicate XCTNSPredicateExpectations, held 2 s, the shot before the assertions.
   Written; the hosted run is outstanding.
2. Review loop, validation, draft PR, hosted run; then out of draft to Baron's pool.
