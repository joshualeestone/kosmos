# signinhint-10937: the iPhone code step says the account rule where it is seen (kosmos#10937)

Josh 12-12 16:59: the code step's footnote ("No code yet? ... Codes go only to addresses with a Kosmos+ account.") is too easy to miss; make it much more visible, not ugly. Three designs went to him (images in the Fleet Builders project, `signin-hint-designs/`). 17:06: the button reads "New to Kosmos+?"; he picked no design, so B (our pick) is built, and he can swap. Merges after the cut.

## Why it was missed
The code step focuses the code field when it opens, so the number pad is up, and the footnote and New to Kosmos? were below it.

## This branch
- Code step (not a fresh sign-in): a native card above the code boxes (Palette.card, radius 12, no outline; Mona's look review m14528): "We sent a six-digit code to <address>, if it has a Kosmos+ account." with the address in bold, then "No code yet? Check the address for a typo, and look in spam." The same words for every address; it is true for every address (kosmos#2664).
- "Send again" beside "Sign in" in one row, so both stay above the number pad (Splinter 17:07). The label was "Send the code again" (ours, from #7042, not Josh's); at half width it wrapped to two lines (Mona m14532), so it takes the words the steps-sent screen already uses. VoiceOver reads Sign in first. When the code field takes focus, the row is scrolled into view above the pad, for the larger text sizes where the column does not fit.
- Josh sees one line on the card: a capsule beside the rounded-rectangle Sign in is a shape mismatch, both the app's own; his call.
- New to Kosmos+? stays below, where it was: inside the card it pushed Sign in under the pad on an iPhone SE (measured on the mockup: 42 pt under at default text, 54 pt one size larger).
- A fresh sign-in's code step (fixedEmail) is unchanged: its address is the signed-in account's own.
- "New to Kosmos?" becomes "New to Kosmos+?" on the email step, the code step, and the sign-up screen's title (`SignIn.newHere`, `SignUp.newTitle`).
- Tests: LogicTests (the new sentence, same words for two addresses; the check line; the new button word), TextSetupUITests and BoardHandoffUITests (the new word; the rule above the boxes; Send again beside Sign in; both above the number pad when the pad shows).

## Weakest premise
The layout numbers come from an HTML mockup in WebKit, not a build: Dynamic Type and the real button heights can differ. The UI test asserts both buttons are above the pad on the CI simulator, but only when a software keyboard shows (a simulator with a hardware keyboard attached shows none), and only on the CI device size, not on an SE.
