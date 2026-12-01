# holdrow-8405: a for-you hold's row shows its question and suggestion whole (kosmos#8405)

**Done means:** in the iPhone's Tasks list a hold for the person shows the question AND the suggested answer, at ordinary text sizes,
seen in a simulator with an ordinary question, with main as the control.

**Found 2026-11-30** by the first screenshot of it (TestFlight 76's commit): the words were right and tested, but the row allows
two lines and the wait ("Waiting on you for 3 minutes") is the first, so the hold was cut mid-question.

**Decided:** no line limit for that line only, as the who-left line has none and the board shows it whole. Rejected: a limit of
four (a long question would push the suggestion, which comes last, off again); moving the suggestion to its own line above (the
board's wording and order are shared on purpose).

**Weakest premise:** that a for-you question stays short enough that a whole one is a fair row; an agent can write a long one.

**Review 1 (sonnet): nothing above a NIT.** Taken: rowLine asks the same rule. Left: a source check is not the drawing (the shot is).

**Seen 2026-11-30 21:19 CST** (simulator, iPhone 17, iOS 26.5, sample data with a for-you hold, a scratch copy of this branch one commit
earlier, the row's drawing the same): the question, the suggestion and the last line all show, light and dark, and at an
accessibility size, where it runs on under the tab bar as rows there do. Control, TestFlight 76's commit: cut at "which photo
goes on the co...". Shots: ~/work/design-shots/kosmos-8405/.
