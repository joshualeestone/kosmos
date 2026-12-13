# signinroom-10946: the iPhone code step, follow-ups from #10937's review cap (kosmos#10946)

PR #10950 (kosmos#10937) stopped at the 8-round review cap with four points left open. This branch takes them.

## The four points

1. **Room above the pad.** `proxy.scrollTo(codeRowID, anchor: .bottom)` left Send again and Sign in flush with the top of
   the number pad when the step is taller than the space (an iPhone SE, large text). Now the row carries 8 pt of padding
   under its id, taken back outside it (`.padding(.bottom, 8).id(...).padding(.bottom, -8)`), so the scroll aims 8 pt
   below the row and the layout around the row does not change. The UI tests assert at least 6 pt (2 pt for rounding),
   which a flush row fails.
2. **Landscape.** The guard skipped the scroll when the space above the pad was under 300 pt, read when the timer fires.
   With a slow pad, in landscape, the space can still be the larger one from before the pad, so the scroll ran. Now the
   guard also reads the size class (compact height: an iPhone on its side), which the pad does not change, kept in State
   so the timer reads its current value. Rejected: width against height. On an iPhone SE in portrait with the pad and
   its suggestion bar up, the space is about 343 pt tall and 375 wide, so width against height would call it landscape
   and skip the scroll on exactly the phone that needs it. The 300 pt check stays as well (a short space that is not an
   iPhone on its side).
3. **The sentence.** `SignIn.codeSentWords` is what the logic test checks; the view joins the same three parts itself, for
   the bold address. The UI test now checks the whole label (the sample address with its break points), so a drift in
   the view's join fails it.
4. **The CI iPhone's fit.** The default-text test assumed New to Kosmos+? fits above the pad on the CI iPhone (the
   smallest the selected Xcode offers). Now it reads whether the step fits (the title still below the Back bar) and checks
   New to Kosmos+? in view only then; Send again and Sign in are checked on every iPhone. Where the step does not fit, the
   row is scrolled into view by design, and the large-text test covers that.

A new UI test turns the simulator on its side and checks the code boxes stay in view with the pad up. It does not slow
the pad, so it cannot show the race the size class closes; it shows the landscape guard works at all (control: with both
checks removed, the size class and the 300 pt, it must go red; with the simulator's quick pad the 300 pt check alone
still holds it). ui-sample.sh's count for TextSetupUITests goes from 8 to 9.

## Tests

TextSetupUITests on a fresh iPhone 17e simulator (iOS 27.0), as ui-sample.sh picks the smallest iPhone. Controls, each
run red and then restored: the gap set to 0 (the row flush with the pad) fails the large-text test; both landscape checks
removed fails the on-its-side test; a changed word in the view's join fails the sentence check.
