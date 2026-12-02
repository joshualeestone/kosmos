# iossignup-9615: making a Kosmos+ account in the iPhone app, slice 1 (kosmos#9615 (b))

Splinter's split (12-01 10:42): Mona builds slice 1 (email, terms and code against the existing /v1/signup routes, the
same screens for every address), branch only, for TestFlight 79 or later; Angel keeps the plan, the second step and the
passkey, and reviews. Angel's seam (m8073) kept her lines out of this slice until #9624 merged; since then this slice
rewires the newHere link, removes its note and updates its UI test (see "After #9624 merged (12-02)"). ui-sample.sh is
not touched.

## What it does
- SignUpLogic.swift (`enum SignUp`): the two routes, start's and verify's bodies (the device proof signed for the
  "signup" door, the terms version agreed to), verify's answer (sign-in's own, except a terms refusal), the step it
  leads to (sign-in's, except a wrong code stays on the sign-up code step), and the words.
- SignIn.Step gains `.signUp` and `.signUpCode(email:)` at its end.
- SignInClient: signUpStart and signUpVerify. SignInModel: startSignUp, backToSignIn, signUpSendCode, signUpVerify,
  and `land`, shared with sign-in's take, so an enrol answer goes to the native second-step setup (Angel's).
- SignInView: the two screens (email, a 44 pt terms box with both pages as links, Send code, "Already have an account?
  Sign in"; then the code, Continue, Send the code again, Use a different email) and five DEBUG sample screens
  (signup, signupagreed, signupcode, signupmoved, signuperror), none yet driven by a UI test.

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
Settled by reading (Angel's review, m8092, against kosmos-relay main; not run): signup_verify and signin_verify both
call second::open_enrolment, so the enrol-only token is the same kind and the .setup screens take it unchanged. Its
three outcomes (open_challenge, open_enrolment, issue_session) all route through SignIn.next. Still to run end to end
on a throwaway coordinator.

## kosmos#9620: the Terms version is the one Kosmos+ names, and a moved version asks again
- start's answer names `terms_version` (kosmos-relay termsver-9620); verify sends back that version (SignUp.Agreement),
  or this app's own when an older Kosmos+ names none.
- A terms refusal names the current version: the box is unticked on the code step with the pages to read and the
  sentence termsMoved; Continue needs the tick again, and the same code is sent (still live). Refused again for the
  same version, or naming none: "update Kosmos".
- Proven: run-signup 49/49; a mutant that keeps the box ticked fails "moved mid-way ... asked again". App builds.

## When Angel's line is swapped (her must-do, m8092)
- Her `newHere` link is shown only `if useWebNote != nil` (her f25ee32) and carries the note "It opens the Kosmos+
  sign-in page here in the app. Choose Create one there." With the action model.startSignUp both are wrong: drop the
  useWebNote gate (native sign-up opens no page) and drop or replace the note. Keep it off Sign in again (fixedEmail).
- Her TextSetupUITests test asserts that note and the web view after the tap: change it in the same commit.

## For the PR
- `land` now carries sign-in's own landing too, so sign-in is touched: the logic runners cover the mapping, the native
  screens only a UI check on CI. Say so, and run SignInUITests' sample screens there (Angel, m8092).
- The terms version: since kosmos#9620 (c532c56bbc) the app sends the version Kosmos+ names at start; the built-in one
  is only the answer to an older Kosmos+. The comparison with signin.rs runs only beside kosmos-relay (not on CI), and
  against ~/work/kosmos-relay when KOSMOS_RELAY is unset, which can be behind origin.

## After #9624 merged (12-02)
- Rebased onto main 966b7f5358 with no conflicts. Angel's "New to Kosmos+? Make your account" line opens startSignUp,
  not the web page; not on a fresh sign-in (fixedEmail: every caller but ContentView's main sign-in). Her
  TextSetupUITests test now expects the sign-up step and no web view.
- Review after the rebase: a resend (Send the code again) naming a different version than the first start now unticks
  the box and asks again (Agreement.started returns termsMoved; three logic checks, a mutant without the untick fails
  them); after a move the box stays shown even when ticked (askedAgain), so a tick can be taken back.
- Review round 2: a resend from the code step keeps the typed digits (clearing the field fired the field's own
  error clear and wiped the moved sentence); a first start naming none (an older Kosmos+) then a resend naming a newer
  version now asks again too (a mutant that compares only to a named version fails it); back to sign-in drops the
  agreement and the company address; the box's VoiceOver label is short, the sentence beside it reads the pages.
- Review round 3: a resend clears the old digits unless the pages moved (then they stay, with the sentence); the box is
  disabled while a request is out; the code step gives the typo and spam hint (SignUp.noCode); a check that the
  screen's literal sentence is SignUp.agree with its two links (a reworded mutant fails it).
- Decided, round 3: the Terms and Privacy links open in Safari. Rejected: the app's web view. Those two pages carry no
  price or purchase (measured 12-02: no price, no buy, no checkout; the Terms page names Kosmos+ as a subscription in
  its legal text), and a privacy link is one Apple asks for. Weakest premise: both pages link the home page, which does
  mention buying; if App Review objects to that hop, the fix is pages without the home link, not a change here.
- Review round 4: the resend rule is SignUp.resendKeepsCode (three logic checks; a mutant keeping digits on every
  resend fails one); restart() drops the agreement and company address too; the company path's unsaid move is named in a
  comment (that path never sends the tick); the update sentence no longer says App Store (TestFlight builds read it).
- Review round 5: a resend retires the old code on Kosmos+ (db.rs create_code: one live code per address), so keeping
  the typed digits (round 3) left a dead code behind the moved sentence. The resend always clears them now, and the code
  field clears the error line only on a typed character, not when the app empties it; resendKeepsCode is gone. The
  sign-up code step offers the company sign-in link as sign-in's does. A test of an unreachable state is dropped.
- Review round 6: the shared code field again clears the error on any edit by the person (a backspace to empty too);
  only the app's own emptying on a resend (clearCodeKeepingError, flag set only on a real change) leaves it. A move
  found on a resend says "type the new code we sent" (termsMovedResend), not "tap Continue". The relay comparison
  reads kosmos-relay's origin/main signin.rs (not its working tree, weeks behind here) and names the commit, and also
  checks signup_start still names terms_version.
- Decided, round 6: on the company path from sign-up the box is ticked but not sent; the company's own sign-in then
  asks for the terms on the web page. Rejected: hiding the box when a company is known (the app only learns it from
  the start answer, after the tick). Weakest premise: a person sees the agreement twice; rare (a company address with
  its own sign-in choosing sign-up).
- Review round 7: a UI test of the moved sample (sentence and box shown, the first keystroke clears the sentence, the
  box stays); the clear-by-app flag spares only the empty value it was set for; the relay check pins that verify's
  refusal names terms_version, and a newer TERMS_VERSION there is a note (the app's date is only a fallback).
- Review round 8 (the last of eight): a resend from the code step no longer needs the tick (start carries no terms;
  verify still does), so "Send the code again" after a move is not refused; startSignUp drops the company address too;
  SignUp.agree is documented as a pin. Known and left: the relay comparison is a source substring, run only where a
  kosmos-relay clone is beside (CI skips it with a NOTE); the company path's double ask (round 6 decision) is a slice 2
  follow-up on the card.
- Run on 82250d54f3 (12-02 08:05): 31/31 logic suites and the build passed; the new moved-sentence UI test failed
  before it looked at anything (XCUITest refuses a subscript over 128 characters), so it matches by predicate now.
  SignInUITests ran but its one test skips without a live account (ui-signin.sh), so the shared code field's change on
  sign-in is covered by reading, not by a run.
- Known, as on sign-in: a company sign-in taken from the sign-up code step and refused lands on the email step.
- Not yet: a UI test that drives the other four sample screens (the moved-terms state included), and a model-level test of
  the error line across a resend. Said in the PR.
