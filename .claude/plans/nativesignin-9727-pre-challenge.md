---
pre_challenge: true
method: challenge-loop
branch: nativesignin-9727
diff_hash: 07ba6463d2f42a044db768c197cf6d582650e2d4f5be97ee0d47f86d16af35b8
validation: passed
subdir_audit: passed
timestamp: 2026-12-03T20:14:58Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8 blind reviews, opus and sonnet alternating (the fleet's 8-round cap)
**Converged:** No: stopped at the 8-round review cap (usage rule, 10-22). No BLOCKER in rounds 2 to 8; round 8 raised 2 WARNINGs fixed or kept with reasons.
**Final validation:** validation helper PASSED (hash 443e5b88f2f6, 506 tests, 0 fail), subdir audit rc=0, signup logic 121/121.
**UI:** sign-in UI tests on one simulator, light and dark. 19:00 run 11/12 (code field 22 pt); fixed in 77a200c0c5; 19:50 rerun TextSetupUITests 7/7 in both themes. Shots on kosmos#9727.
**Post-cap change:** 77a200c0c5 only (the invisible code field's font), proved by the UI test that failed before it.

**After the pool's red run (12-03):** rebased onto main (one conflict in the iOS workflow: main had dropped the delete-account suite, only the sign-up step is kept) and one more commit, 0bffea9b60: the two returns to the sign-in screen stand down while the Debug-only failure-screen sample holds (FailureScreensUITests had failed, light and dark), and AllowListUITests allows for rounding in Skip's height (it read 43.99999999999994). No reviewer read that commit; its proof is the UI tests that failed, in CI. Validation again on 0bffea9b60: all 29 iPhone logic suites PASS, validation helper PASSED (hash 47570375a871), subdir audit rc=0.

**Carried in this pull request (12-03 14:1x, the PM's decision of 13:40):** two test-only changes for kosmos#9811, each reviewed and validated on its own branch (uizero-9811, 8 rounds; tensends-9811, 7 rounds, converged), NOT re-reviewed as one diff with sign-in: the runner retries once when xcodebuild starts no test (ios/tools/ui-sample.sh, with its own test), and the TenSends settled read is taken again when XCTest gives no frame. Rebased on main 680a33a32f. On the combined tree: 29 logic suites pass, the retry's test passes, the tree guards pass, and every class in the runner's lists matches its func test count (48 entries; KeyboardSlideUITests is 6 in the UIKit list on purpose), with the control (TextSetupUITests set back to 3) showing as a mismatch.

**Second CI finding (12-03 12:24):** "ui tests 1/2" ran all its tests green and still failed: "66 of 62 ran; TextSetupUITests=7/3". The runner's expected count for that class was main's 3; this branch has 7. One line in ios/tools/ui-sample.sh, no reviewer. The other job's red was the runner (0 of 44 ran, xcodebuild exited 70).

### Per-Iteration Breakdown
The full ledger of each round is in the commit messages under "#### Iteration N"; copied here.

#### Iteration 1
[BLOCKER] a 401 left the dead session stored, so a return to the front showed the tabs again: signed out (signedOutByKosmosPlus).
[WARNING] the 403 screen's Sign in opened the board page: it starts the app's own sign-in (signInAgain).
[WARNING] iOS before 17.4 was told to update: it names 17.4; an unopenable company address has its own sentence.
[WARNING] a key that cannot be kept was told to resend: its own sentence.
[WARNING] Back while busy dropped an account made in flight: disabled while busy.
[WARNING] the code field covered a strip of the boxes, and the paste test typed when Paste was missing: full frame, no fallback.

#### Iteration 2
- [WARNING] signed-out board with the sign-in screen gone and no session: dots forever. Fixed, level check on nativeSignIn.
- [WARNING] denied(asking:true) had no way out. Fixed, "Sign in again" (keeps the address).
- [WARNING] goBack had no busy guard. Fixed.
- [WARNING] Back moved with the centred column. Fixed, pinned top left as an overlay.
- [WARNING] Back from denied(false) loses the email. Not so: it calls differentEmail(), which keeps it. No change.
- [WARNING] no tests of goBack/companyTermsContinue; brittle paste query. Open, next round.
- #9732 (Kitty m8806): the 429 field is retry_after_secs, as sign-in's 429.

Logic: signup 119/119, main 2942/2942; build-for-testing passes.

#### Iteration 3
- [WARNING] Send again success showed nothing. Fixed: "Sent again." under the address.
- [WARNING] retry_after_secs read but unused. Fixed: both send buttons off for the wait.
- [WARNING] level check could restart right after a sign-in held only in memory. Fixed: not when the step is .done.
- [WARNING] pinned Back overlapped tall steps. Fixed: a top safe-area inset, not an overlay.
- [CONVENTION] stale "Create account"/"making an account" comments; dead codeClearedByApp. Fixed.
- [WARNING] "Use a passkey" shows when Kosmos+ offers passkeys, not when the phone holds one. Kept: iOS gives no
  way to ask whether a passkey exists before the sheet. Weakest premise: an empty sheet confuses; revisit if Josh hits it.
- [WARNING] /v1/setup-email not served yet. Expected: kosmos#9732; walked end to end when it is on staging.
- [WARNING] signedOut handler signs out the stored session. Kept: no sequence found; a 401 means that session is dead.
- [WARNING] terms step's Terms/Privacy links open Safari. Kept: links inside a sentence, not the sign-in screen's
  buttons (item 1 is that screen); the pages must be readable.
- [WARNING] iOS 16.0 to 17.3 with a company-only sign-in has no way in. Kept: Josh ruled no web view; the screen
  says to update iOS (companyNeedsNewerIOS).
- [WARNING] code field caret can sit mid-code. Open: measured in the UI run before the PR.

Logic: signup 120/120, main 2942/2942; build-for-testing passes.

#### Iteration 4
- [WARNING] a 429 hold outlived its address and an older timer could lift a newer one. Fixed: per-wait generation;
  a new address, Back or restart ends it.
- [WARNING] no Back on Allow, Set up your computer and the asked-again step. Fixed: Back to the email, address kept,
  letting go of the issued session (drop). "Sign in again" on the asked-again step removed (Back is it).
- [WARNING] New to Kosmos? filled the row with no left pill and jumped when one appeared. Fixed: empty left half.
- [WARNING] terms links open Safari. Ruled in iteration 3: kept.
- [NIT] Sign in on Check your email enabled while busy. Fixed. [NIT] contains("@") check. Fixed: looksLikeEmail.
- [NIT] Send again has no VoiceOver announcement; six boxes do not scale at accessibility sizes; paste takes the
  first six digits of any text. Open, judged in the UI run.
- [CONVENTION] model state machine untested. Open: the logic suites cannot host SwiftUI's model.

Logic: signup 121/121, main 2942/2942; build-for-testing passes.

#### Iteration 5
- [WARNING] text scrolled under the pinned Back, and a tap there could hit it. Fixed: the inset has the ground colour.
- [NIT] Back from Check your email kept a wait running. Fixed. [NIT] startSignUp had no busy guard. Fixed.
- [WARNING] during App Review's window every phone sees "Sign in with password" and no passkey. Kept: the review door
  was offered to everyone in its window before this card (kosmos#7357); the windows are short.
- [WARNING] a tap on a box puts the hidden caret mid-code. Kept: the boxes always show the field's true text, so
  nothing is hidden; judged in the UI run.
- [WARNING] /v1/setup-email is only on kosmos-relay's setupemail-9732 branch. Order: the relay deploys before this
  app ships; said on the card.
- [WARNING] boxes may clip at the largest text size on a 320 pt iPhone. Open: measured in the UI run.

Logic: main 2942/2942; build-for-testing passes.

#### Iteration 6
- [WARNING] "Copy" on the authenticator step was blue text. Fixed: a small outlined pill, 44pt.
- [WARNING] "Skip" on the Allow list is blue text. Kept: that list is kosmos#9670's (Josh's approved Allow design),
  outside sign-in's buttons; it moves with the follow-on look pass on #9670.
- [WARNING] terms links open Safari. Ruled in iteration 3: kept.
- [NIT] "Sent again." not announced. Fixed: a VoiceOver announcement.
- [NIT] code field not focused on its step. Fixed: focused on appear, so the code suggestion needs no tap.
- [NIT] spinner on Sign in during Send again; disabled pills look enabled; paste takes first six digits. Open,
  judged in the UI run.
- [CONVENTION] model transitions untested at logic level. Open, as iteration 4.

Logic: main 2942/2942; build-for-testing passes.

#### Iteration 7
- [WARNING] (UI run, light and dark) the code field over the six boxes was 22 pt tall: a one-line TextField does not
  grow to maxHeight .infinity, so taps and long presses off its middle band missed it. Fixed: minHeight 58.
- (UI run shots) "Sign in with password" wraps and New to Kosmos? does not, so the row's pills differed in height.
  Fixed: both fill the row; a UI check holds them to one height.
- [WARNING] terms tick box and links were blue. Fixed: ink. The links still open the pages in Safari (kept, as
  iteration 3: the terms must be readable before agreeing).
- [WARNING] no test of the code step's focus. Fixed: the keyboard must be up before any tap.
- [WARNING] the no-computer screen's UI test was dropped. Restored.
- [WARNING] /v1/setup-email not on relay main. Release order: kosmos#9732 deploys first (on the card).
- [WARNING] endless dots if the phase is already signed out. Covered by the level check on nativeSignIn (iteration 2).
- [CONVENTION] stale code-field comment fixed. [NIT] malformed address now gets its own sentence.

Logic: signup 121/121, main 2942/2942; build-for-testing passes.

#### Iteration 8
- [WARNING] six boxes unscaled at large text; the field could fall short of grown boxes. Fixed: capped at xxxLarge.
- [NIT] companySignIn() had no busy guard. Fixed.
- [WARNING] Allow list's "Skip" is blue text. Kept, as iteration 6 (kosmos#9670's list; its look pass follows).
- [WARNING] terms links leave the app for Safari. Kept, as iteration 3; ink, not blue, since iteration 7.
- [WARNING] a request answered after restart() or a closed fresh sign-in leaves its session unused. Kept: the
  stale-answer guard is deliberate (no session lands on a screen the person left); an unused Kosmos+ session
  expires on the server. Weakest premise: the server's expiry; if an orphan ever shows in devices, drop it there.
- [NIT] spinner on Sign in during Send again; 401 on Allow shows it up to 3 s; weak negative UI asserts;
  Board.opensSignInPage unused. Open, follow-ups.

Review loop at its cap (8 rounds, opus and sonnet alternating). No blocker in rounds 2 to 8.

