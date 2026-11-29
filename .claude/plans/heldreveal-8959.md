# #8959: AutomationUITests reaches the held posts with enough swipes

AutomationUITests.testAutomationRowOpensTheNativeScreen went STILLRED on PR #9359 and FLAKY on PR #9356 (neither touches
the held posts) with "the stopped post is missing". It revealed the held posts' Release with 4 swipes and the stopped
row with 3; the sections added under them since slice D1d2b (where each agent stands, the posts list) changed what a
swipe reaches, and a lazy List builds a row only near the screen. Both reveals now allow 8 (reveal stops as soon as the
row is on screen, so a higher count costs nothing once reached).

Weakest premise: reasoned from the layout and the two reds, not measured on a simulator here; CI's UI run on this PR is
the measurement.
