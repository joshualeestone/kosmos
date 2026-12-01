# newtokosmos-9615: no dead end on the iPhone for a person with no account (slice a)

Finished means: on the iPhone's email step and code step, every address sees the same "New to Kosmos+? Make your
account" link to <coordinator>/signup and a note to come back and sign in; the code step also says a code goes only to
an address with an account. Nothing Kosmos+ answers changes, so nothing reveals whether an email has an account.

- SignInLogic.swift: the three sentences and signupPage(coordinator:), which follows KosmosConfig.coordinatorOrigin.
- SignInView.swift: the email step's grey "Make your account on your computer" footnote becomes the link + note; the
  code step gains the sentence + link (not on "Sign in again", whose email is fixed and already has an account).
- LogicTests/main.swift: the page follows the coordinator. KosmosUITests/TextSetupUITests.swift: the link on both
  steps, the sentence on the code step, and a tap leaving for the page; ui-sample.sh's count for that class 2 -> 3.

Measured before building: login.kosmosplus.com/signup at 390 px, Chromium and WebKit, read only (on the card).
Weakest premise: Apple's purchase rules. The sign-up page sells nothing today; once it takes payment, this link must
point at the Mac download instead (#9615 plan, part b).
