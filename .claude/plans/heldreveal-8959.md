# #8959: AutomationUITests reaches the held posts with enough swipes

AutomationUITests.testAutomationRowOpensTheNativeScreen went STILLRED on PR #9359 and FLAKY on PR #9356 (neither touches
the held posts) with "the stopped post is missing". It revealed the held posts' Release with 4 swipes and the stopped
row with 3; the sections added under them since slice D1d2b (where each agent stands, the posts list) changed what a
swipe reaches, and a lazy List builds a row only near the screen. Both reveals now allow 8 (reveal stops as soon as the
row is on screen, so a higher count costs nothing once reached).

Weakest premise: reasoned from the layout and the two reds, not measured on a simulator here; CI's UI run on this PR is
the measurement.

## Review (sonnet, 23:4x CST 11-28): no BLOCKER, 1 MAJOR, 3 MINOR.
- MAJOR the real flake: reveal read exists and isHittable right after a swipe, while the scroll was still settling and the lazy row not yet built (a flake, not a distance, since it passed on retry): each look now waits up to a second for the row before the next swipe. The swipe counts stay at 8.
- M kept: no swipe-down recovery if a swipe carries the row off the top (Release and the stopped row are adjacent; unlikely); the cause is reasoned, not measured on a simulator here (CI's UI run on this PR is the measurement); the absence checks after the stopped row rely on the existence assert before them (they do).
- Loop ends here.
