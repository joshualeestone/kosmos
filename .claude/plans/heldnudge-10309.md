# heldnudge-10309: AutomationUITests finds the stopped post that is built but under a bar

Card: kosmos#10309 (Mona Lisa's 7-day count). Assigned by Splinter 21:50 CST 12-06.

## Finished looks like

testAutomationRowOpensTheNativeScreen no longer fails "the stopped post is missing" on unrelated branches. The app is not
changed, because the app was right.

## App or test: the test (read from two kept bundles)

- Run 47595380261 (pjmissed-10153, first try failed, retry passed) and run 47572151659 (nolistheight-9955, both tries
  failed). In both, while the first held post's Release is on screen, the stopped post's Discard EXISTS with its right
  label ("Discard “A post by eli (row 2)”") but is not hittable: it sits under the tab bar (y 778 of 844; the list's
  visible band is about 101 to 703).
- reveal() then does a full swipeUp, which moves the List about 700 points: the row lands under the navigation bar
  (y 55 in one bundle, 80 in the other), still not hittable, and the next swipe takes it off the top, where the lazy
  List drops it. The remaining swipes run down the screen to Language and the Recommender; the 5 s wait then fails.
- Whether it lands in the band depends on where p1 happened to stop, which is why a plain rerun passes 4 times in 5.

## The call

reveal(): a row that exists but is not hittable is dragged toward the middle of the window by its own distance from it,
capped at a third of the window, slowly and held (the repo's EndPull/DotsRefresh drag pattern) so the List does not
fling. Only a row not built yet gets the old full swipe. The drag starts at the left edge (x 0.12), away from the
switches on the right. A row within 40 points of the middle that is still not hittable gets one more look (a frame can be
stale) and then reveal() stops moving it. Review 1 asked for that second look.

Swipes and nudges are counted apart (review 2): a caller's swipe budget (2 or 3 at several call sites) is spent only on
full swipes, and reveal() allows at most 6 nudges. After the sixth, a built row that is still not hittable falls back
to the full swipe, so the old overshoot can still happen then; one nudge normally lands the row (it moves the row by its
own distance from the middle, up to a third of the window).

Rejected: more swipes (the swipe is the fault, more of them overshoot more); a longer wait (the row exists, waiting
changes nothing); swipeUp(velocity: .slow) (still a fling of unknown length).

## Weakest premise

That element.frame of a built-but-unhittable row is current. One bundle's debug description repeated one frame across
several looks; the activity order (exists, then not hittable, then swipe) is the firmer evidence. If the frame is stale,
the drag goes the wrong way for one step and the next look corrects it.

## Not covered

Not run on a simulator here (a local boot takes the board down on the fleet Mac). Checked: the file type-checks against
the iOS simulator SDK, with a control (a broken copy fails). The pull request's iPhone run is the real test.
