# newtokosmos-9615: no dead end on the iPhone for a person with no account (slice a)

Finished means: on the iPhone's email step and code step, every address sees the same "New to Kosmos+? Make your
account" line, which opens the Kosmos+ page in the app's own web view (useWeb, as "Sign in with your company's
account" does), with "It opens the Kosmos+ sign-in page here in the app. Choose Create one there." under it; the code step also
says "No code yet? Check the address for a typo, and look in spam. Codes go only to addresses with a Kosmos+
account." Nothing Kosmos+ answers changes, so nothing reveals
whether an email has an account. Not on "Sign in again" (its email is fixed and already has an account).

- SignInLogic.swift: the three sentences.
- SignInView.swift: the email step's grey "Make your account on your computer" footnote becomes the line and note; the
  code step gains the sentence, the line and the note.
- KosmosUITests/TextSetupUITests.swift: the line and note on both steps, the sentence on the code step, and a tap that
  leaves the sign-in screen for a web view with the app still in front; ui-sample.sh's count for that class 2 -> 3.

The page: "/" serves the sign-in page (coordinator lib.rs), which is in sign-up mode only at /signup (signin.html
SIGNUP), so at "/" it shows "No account yet? Create one." Measured before building: login.kosmosplus.com/signup at
390 px, Chromium and WebKit, read only (on the card).

## Review iteration 1: the link opens the in-app page, not Safari
In Safari the sign-up page cannot tell it came from the app (IN_IOS_APP reads window.webkit.messageHandlers.kosmosSession,
which only the app's web view registers), so CAN_BUY_HERE is true there, and the sign-up already routes an account with
no Mac to the Stripe checkout once accounts stop being born entitled: the link would become an outside purchase link
from the app with no app change. Now the line calls useWeb, the same in-app page as "Sign in with your company's
account": the page knows it is in the app (no purchase, whatever the server's setting), its sign-in screen offers
"No account yet? Create one." (/signup), and its signed-in render calls handToApp, which signs the app in.
Weakest premise: that a sign-up finished in that page signs the app in; read from signin.html, not measured.
Deferred: the code step's "We sent a six-digit code to <email>." is Mona Lisa's reviewed copy; the new line under it
says plainly a code goes only to an address with an account. Rewording it is slice (b)'s, with design.

## Review iteration 2
- The code step's new line read as contradicting "We sent a six-digit code to <email>." just above it; it is now
  "No code? Codes go only to addresses with a Kosmos+ account." (the reviewer's wording), which reads as the answer to
  a code that does not come. The sentence above stays (design's copy; slice b).
- The UI test now also asserts the note on both steps and that a web view shows after the tap.
- CentredWaitsUITests (not in CI) is run by hand on iOS 27 beside it, since the email step grew by a line.

## Review iteration 3
- An account holder whose code is slow, in spam or mistyped read "Codes go only to addresses with an account" as the
  reason and was sent to sign-up, where no code comes either. The line now leads with the typo and spam check, as the
  board's own sign-up link does (web/index.html), and the new-account route after it.
- The note names the page as the app's other note does ("the Kosmos+ sign-in page"). The doc comment now says the
  hand-back after a page sign-up is read, not measured. newHere's comment states its dependency on fixedEmail.
- UI on iOS 27 at 036a4343bc: TextSetupUITests 3/3 and CentredWaitsUITests 2/2 (by hand; not in CI), load 142.

## Review iteration 4
- The typo-and-spam wording's source is the board's web page (web/index.html), not the Kosmos+ sign-in page; the
  comment and this plan now say so.
- Still deferred, logged on the card: "We sent a six-digit code to <email>." above the new line (design's copy, slice b),
  and that the UI check proves a web view opened, not which page (stated in the test).
- The UI rerun on this commit was stopped at Splinter's 10:48 ruling (no simulator runs on this Mac while Josh uses
  it); the PR's CI sample-board job runs TextSetupUITests.

## Review iteration 5
- The line and note now show only where the caller passes useWebNote (its useWeb opens a page), so a caller whose
  useWeb only closes a sheet can never show an untrue note; the note uses the app's hand-off note (OpensOnBoardNote),
  as "Sign in with your company's account" does.
- Close on the opened page returns to the tabs signed out, as the company link already does from the email step; now
  reachable from the code step too. Not changed here.
