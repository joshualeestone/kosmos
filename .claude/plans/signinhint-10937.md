# signinhint-10937: the iPhone code step says the account rule where it is seen (kosmos#10937)

Josh 12-12 16:59: the code step's footnote ("No code yet? ... Codes go only to addresses with a Kosmos+ account.") is too easy to miss; make it much more visible, not ugly. Three designs went to him (images in the Fleet Builders project, `signin-hint-designs/`). 17:06: the button reads "New to Kosmos+?"; he picked no design, so B (our pick) is built, and he can swap. Merges after the cut.

## Why it was missed
The code step focuses the code field when it opens, so the number pad is up, and the footnote and New to Kosmos? were below it.

## This branch
- Code step (not a fresh sign-in): a native card above the code boxes (Palette.card, radius 12, no outline; Mona's look review m14528): "We sent a six-digit code to <address>, if it has a Kosmos+ account." with the address in bold, then "No code yet? Check the address for a typo, and look in spam." The same words for every address; it is true for every address (kosmos#2664).
- New to Kosmos+? is inside the card, under the spam line, outlined (Splinter 12-12 17:12: it is the way forward for exactly the person this screen fails, so it must be in view with the pad up). It no longer shows below the buttons on this step.
- "Send again" beside "Sign in" in one row, so both stay above the number pad. The label was "Send the code again" (ours, from #7042, not Josh's); at half width it wrapped to two lines (Mona m14532), so it takes the words the steps-sent screen already uses. Send again is outlined in Sign in's rounded rectangle (radius 12, set on both), so the pair matches (Splinter's call, 17:12). Only this step's Sign in gets the radius; other steps' main buttons keep the system shape, and the email step's New to Kosmos+? keeps its capsule. That is for the look review to accept or widen. VoiceOver reads Sign in first.
- Measured on the mockup (`signin-hint-designs/B-built.png`): on an iPhone 15 everything fits above the pad with 42 pt to spare. On an iPhone SE it cannot all fit (Sign in 4 pt under at default text, 16 pt one size larger, with the card's padding already tightened to 12/14), so when the code step opens or the code field takes focus, the screen scrolls the row into view; the title moves partly off the top.
- A fresh sign-in's code step (fixedEmail) is unchanged: its address is the signed-in account's own. It keeps "Send the code again" on purpose: there it is a full-width button alone in its row, where the longer words fit on one line, and this card changes nothing on that screen.
- "New to Kosmos?" becomes "New to Kosmos+?" on the email step, the code step, and the sign-up screen's title (`SignIn.newHere`, `SignUp.newTitle`).
- Tests: LogicTests (the new sentence, same words for two addresses; the check line; the new button word), TextSetupUITests and BoardHandoffUITests (the new word; the rule above the boxes; New to Kosmos+? in the card; Send again beside Sign in; all three above the number pad when the pad shows, read after the pad has settled).

## Weakest premise
The layout numbers come from an HTML mockup in WebKit, not a build: Dynamic Type and the real button heights can differ. The UI test asserts both buttons are above the pad on the CI simulator, but only when a software keyboard shows (a simulator with a hardware keyboard attached shows none), and only on the CI device size, not on an SE.
