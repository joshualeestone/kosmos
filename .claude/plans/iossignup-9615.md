# iossignup-9615: making a Kosmos+ account in the iPhone app, slice 1 (kosmos#9615 (b))

Splinter's split (12-01 10:42): Mona builds slice 1 (email, terms and code against the existing /v1/signup routes, the
same screens for every address), branch only, for TestFlight 79 or later; Angel keeps the plan, the second step and the
passkey, and reviews. Angel's seam (m8073): her lines in SignInLogic.swift and SignInView.swift (the newHere link and
its notes), TextSetupUITests.swift and ui-sample.sh are not touched here.

## What it does
- SignUpLogic.swift (`enum SignUp`): the two routes, start's and verify's bodies (the device proof signed for the
  "signup" door, the terms version agreed to), verify's answer (sign-in's own, except a terms refusal), the step it
  leads to (sign-in's, except a wrong code stays on the sign-up code step), and the words.
- SignIn.Step gains `.signUp` and `.signUpCode(email:)` at its end.
- SignInClient: signUpStart and signUpVerify. SignInModel: startSignUp, backToSignIn, signUpSendCode, signUpVerify,
  and `land`, shared with sign-in's take, so an enrol answer goes to the native second-step setup (Angel's).
- SignInView: the two screens (email, a 44 pt terms box with both pages as links, Send code, "Already have an account?
  Sign in"; then the code, Continue, Send the code again, Use a different email) and four DEBUG sample screens.

## Where slice 1 ends
verify answers `{"enrol": true, "token", "sms_available"}` for a new account, and SignIn.next turns that into
`.setup(token:sms:)`: the second step is Angel's. The entry point is ONE line, Angel's `newHere` link action (today
useWeb): it becomes `model.startSignUp` after her branch newtokosmos-9615 merges (this branch rebases on it).

## Decided
- The same screens and the same request for any address: Kosmos+ sends a sign-up code to an address that has an account
  too, and verify then signs that person in; nothing on screen says whether an address is known.
- The box must be ticked before a code is sent (Kosmos+ asks only at verify, when it makes the account; asking at the
  start too keeps the screen the same for every address).
- A terms refusal means this app's version is old (the box was ticked): it says to update Kosmos from the App Store,
  in place of Kosmos+'s words about reloading a page.
- A company that requires its own sign-in: as on sign-in (Apple's sheet, or the web page).

## Rejected
- Reusing sign-in's code step for the sign-up code: its Send the code again would send a sign-in code, which cannot
  be spent at /v1/signup/verify.
- A Toggle for the terms: a switch reads as a setting, not an agreement; a box with the sentence beside it is what
  the web sign-up shows.

## Proven
- ios/LogicTests/run-signup.sh 34/34; two broken copies (proof signed for "signin"; a wrong code sent to sign-in's
  code step) each fail their tests. The terms version is compared with kosmos-relay's signin.rs when it is beside.
- Every ios/LogicTests runner passes (31). The app builds for the iOS Simulator (xcodebuild, background priority,
  through the queue, no simulator boot).

## Not yet
- A UI check of the two screens: no simulator on this Mac today (Splinter, 10:49: Josh's board). On CI or Mortals.
- A live run against a throwaway coordinator (never production): not done.

## Weakest premise
That the app's existing second-step setup takes a sign-up's enrol token exactly as a sign-in's: the coordinator says
it is "the same enrol-only token /v1/signin/verify uses" (docs/coordinator-api.md); not run end to end yet.
