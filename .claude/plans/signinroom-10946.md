# signinroom-10946: the iPhone code step, follow-ups from #10937's review cap (kosmos#10946)

PR #10950 (kosmos#10937) stopped at the 8-round review cap with four points left open. This branch takes them.

## The four points

1. **Room above the pad.** `proxy.scrollTo(codeRowID, anchor: .bottom)` left Send again and Sign in flush with the top of
   the number pad when the step is taller than the space (an iPhone SE, large text). Now the scroll aims at a 1 pt mark
   overlaid on the row, placed 8 pt below its bottom by an alignment guide; an overlay takes no room, so the layout
   around the row does not change. Built first and measured to do nothing: padding under the id taken back outside it
   (the row still ended flush with the pad on its side). Measured: upright, an iOS 27.0 pad is drawn about 17 pt
   above the frame XCTest reports for it (screenshot: a row flush with the drawn pad read 17 pt clear of the frame), so
   upright a test cannot tell 8 pt from none; on its side the drawn pad and the frame agree, so the landscape test checks
   the gap (at least 6 pt).
2. **Landscape: the skip is removed, not firmed up.** The card asked for a firmer landscape test for the skip review 7
   added (no scroll under 300 pt above the pad), on the premise that the row at the bottom edge would push the code boxes
   off the top. Measured on an iPhone 17e simulator, at the default and an accessibility text size, with the skip
   removed: the boxes stay below the Back bar (80 pt and 99 pt, the bar at 42 and 32), and with the skip in place Sign
   in sat under the pad (235 pt, the pad at 219). The number pad has no return key and six digits do not submit, so Sign
   in is the only way on. So the row now scrolls into view in landscape too, and again when the iPhone turns with the
   code field focused (a turn is not read as the pad opening, so nothing else would). The race the card names (a timer
   reading the height from before a slow pad) no longer matters, since no guard reads it. Rejected: deciding landscape by
   the size class (built first, then measured: it kept the harm) and by width against height (an iPhone SE upright with
   the pad and its suggestion bar up is wider than the space is tall, so it would read as landscape).
   Weakest premise: one simulator size. On a smaller iPhone at a larger text size the boxes could move partly under the
   Back bar; they keep focus, so typing still lands, and Sign in stays reachable, which is the trade made here.
   A side effect seen in the measuring: the large-text test, run straight after a landscape test, launched while the
   simulator was still turning back, and the skip left the row under the pad. The turn trigger covers that.
3. **The sentence.** `SignIn.codeSentWords` is what the logic test checks; the view joins the same three parts itself, for
   the bold address. The UI test now checks the whole label (the sample address with its break points), so a drift in
   the view's join fails it.
4. **The CI iPhone's fit.** The default-text test assumed New to Kosmos+? fits above the pad on the CI iPhone (the
   smallest the selected Xcode offers). Now it reads whether the step fits (the title still below the Back bar) and checks
   New to Kosmos+? in view only then; Send again and Sign in are checked on every iPhone. Where the step does not fit, the
   row is scrolled into view by design, and the large-text test covers that.

A new UI test turns the simulator on its side and checks the code boxes are in view and Send again and Sign in are 6 pt
or more above the pad. ui-sample.sh's count for TextSetupUITests goes from 8 to 9.

## Tests

TextSetupUITests on a fresh iPhone 17e simulator (iOS 27.0), as ui-sample.sh picks the smallest iPhone. Controls, each
run red and then restored: the gap set to 0 fails the on-its-side test; the landscape skip put back fails it too (Sign in
under the pad); the address joined without its break points fails the whole-sentence check (the older start and end
checks pass on it).
