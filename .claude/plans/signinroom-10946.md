# signinroom-10946: the iPhone code step, follow-ups from #10937's review cap (kosmos#10946)

PR #10950 (kosmos#10937) stopped at the 8-round review cap with four points left open. This branch takes them.

## The four points

1. **Room above the pad: 12 pt of real padding under the row (after CI measured it under the pad); the rest stays on
   kosmos#10986.** Two earlier ways of aiming the scroll 8 pt below the row were built on a local simulator (iOS 27.0):
   padding under the id taken back outside it, and a 1 pt mark overlaid on the row and placed by an alignment guide.
   With each the row still ended flush with the pad on its side. CI's probe later showed why neither could work: the
   mark's frame read flush with the row, so the guide moved nothing, and neither try added layout space. Also measured
   on iOS 27.0: upright, the pad is drawn about 17 pt above the frame XCTest reports for it, so an upright test cannot
   see the gap; on its side the two agree. #10986 keeps a test that pins the gap and the gap upright.
   Effects of the padding, reasoned and not measured: the account holder's code step (the only one with the row; Not now
   shows only on a fresh sign-in, which has no padded row) is 12 pt taller, a step short enough to sit centred moves up
   about 6 pt, and on its side the boxes need 12 pt
   more room under the Back bar (the side test's pinned case now starts at 170 pt of space, from 150).
2. **Landscape: the skip is removed, not firmed up.** The card asked for a firmer landscape test for the skip review 7
   added (no scroll under 300 pt above the pad), on the premise that the row at the bottom edge would push the code boxes
   off the top. Measured on an iPhone 17e simulator at the default text size, with the skip removed: the boxes stay
   below the Back bar (80 pt, the bar at 42); an accessibility-size reading is not cited, as its numbers did not add up
   against the default one and were not re-measured. With the skip in place Send
   again ended under the pad (235 pt, the pad at 219). The number pad has no return key and six digits do not submit, so Sign
   in is the only way on. So the row now scrolls into view in landscape too, and again when the iPhone turns with the
   code field focused (a turn is not read as the pad opening, so nothing else is sure to; a later pad resize at the
   new width may also fire, and no run has measured the turn trigger with the other taken out). The race the card names (a timer
   reading the height from before a slow pad) no longer matters, since no guard reads it. Rejected: deciding landscape by
   the size class (built first, then measured: it kept the harm) and by width against height (an iPhone SE upright with
   the pad and its suggestion bar up is wider than the space is tall, so it would read as landscape).
   Weakest premise: one simulator size and one sample. Reasoned, not measured: on its side the space above the pad is
   about 177 pt on an iPhone 17e on iOS 27.0 (194 on CI's iOS 26.5), and a company's sign-in link (about 50 pt) or an error line between the boxes and the
   row, or a smaller iPhone or a larger text size, would push the focused boxes partly under the Back bar. They keep
   focus, so typing still lands, and Sign in stays reachable, which is the trade made here.
   A side effect seen in the measuring: in one local run the large-text test, run after a landscape test, launched
   while the simulator was still turning back, and the skip left the row under the pad. With the skip gone the row is scrolled
   on that launch too; the tests now also start upright (setUp) and turn back in tearDown.
3. **The sentence.** `SignIn.codeSentWords` is what the logic test checks; the view joins the same three parts itself, for
   the bold address. The UI test now checks the whole label (the sample address with its break points), so a drift in
   the view's join fails it.
4. **The CI iPhone's fit.** The default-text test assumed New to Kosmos+? fits above the pad on the CI iPhone (the
   newest "e" model ui-sample.sh finds, or else the newest plain iPhone). Now it reads whether the step fits (the title still below the Back bar) and checks
   New to Kosmos+? in view only then; Send again and Sign in are checked on every iPhone. Where the step does not fit, the
   row is scrolled into view by design, and the large-text test covers that. So the default-text fit is no longer
   pinned on any iPhone: that is the trade the card asked for (a smaller CI iPhone is not a red). On the not-fit branch
   New to Kosmos+? is swiped into view (up to three swipes) before the test taps it, so the tap cannot land on Back.
   That branch is unmeasured: on the iPhone 17e the step fits and no swipe happens.

A new UI test opens the code step upright, waits for the pad, turns the device on its side, and checks the code boxes
are in view and Send again and Sign in are not under the pad. It checks where the row ends up after a turn, not which
trigger moved it (the turn's, or a later pad resize at the new width, which can also fire). It always requires
the row and the boxes to end above the pad; the boxes' top below the Back bar only where the space is at least 170 pt
(the iPhone 17e has about 177 on iOS 27.0, 194 on iOS 26.5), so a smaller CI iPhone is not a red for the trade named above; below that the boxes
must still end below the Back bar (partly under it is the trade, wholly under it is a red). Every test in the class now starts upright (setUp): besides the large-text launch above, in another local run
testTheSignInScreenIsButtonsAndSixBoxes launched on its side and hung. ui-sample.sh's count for TextSetupUITests goes from 8 to 9.

## Tests

Local simulator runs (iPhone 17e, iOS 27.0) before they were stopped: the class passed on the first commit; with the
landscape skip in place (the whole-sentence equality, zero-width spaces included, was in that first commit and
passed, so XCTest passes them through in the label), the on-its-side test's measurements showed Send again under the pad (235 pt, pad at 219), and with
it removed both the boxes and the row in view; one run of testTheTextScreens failed ("the phone pad covers Text me a
code") and passed in the class and three times alone. Its cause is unmeasured: the screen is one this change does not
touch, but the run was in a class that turned the device, so the orientation leak (now reset in setUp) may be it. From here the iPhone tests
run only on CI's hosted Macs (the PR's ui tests and uikit list jobs).

CI, first run on the PR (ios run 49064390618, head c6554d1b45, before the padding): the other 8 tests of this class
passed and the uikit list shard 2/2 passed; ui tests 2/2 and uikit list 1/2 did not run (the run stops its other halves
after a failure). The on-its-side test failed both tries, with the same reading each
time: Send again ended at 230 pt with the reported pad top at 226. That flow, turning after the pad is up, was written
after the local simulator stopped, so CI was its first run. Not a timing race: the two tries took 14 s and 25 s and read
the same, a pad settling late would shrink the space and re-fire the shrink trigger, and point 1 measured that the scroll
target does not move where the row lands on its side. The likelier cause is a fixed gap of about 4 pt on CI's iPhone
between the scroll view's visible bottom and the pad frame XCTest reports (locally on the 17e the two were flush), which
the #10986 probe measured (ios run 49064725285, same iPhone 17e on iOS 26.5, not the iOS 27.0 used locally): on its side
the row ended at 229-230 against a pad top of 226, the same with the turn trigger taken out; the scroll view spans the
whole window; and the overlaid mark read flush with the row (535-536 upright, 228-229 on its side), so its alignment
guide moved nothing and that earlier try never aimed lower. Call: 12 pt of real padding under the row, inside the view
the scroll aims at, which moves the row up whether scrollTo's target or the content's end places it. Rejected: aiming
lower without layout space (both earlier tries, which measured nothing) and a longer delay (identical readings). Weakest
premise: that a layout change under the row moves it, which only the next CI run shows; the test's UI-NOTE prints the
positions either way. The gap upright (where the test cannot see 17 pt) and a test that pins a gap stay on #10986.

Not covered by any test: on its side at a large text size (where the boxes are most likely to go under the Back bar),
and an iPad turned (no size-class change there; the pad's new height is the only trigger, and the removed skip never
applied on an iPad, whose space is always over 300 pt); the code step opening already on its side (the step and focus
triggers now scroll there too); and a person who scrolled up to read the card with the pad up and then turns the phone,
who is now brought back to the row. The turn trigger itself has no test that fails without it (see point 2). The portrait reset waits 2 s after a turn rather than
reading the window, so it is a mitigation of the measured leak, not a proof against it.
