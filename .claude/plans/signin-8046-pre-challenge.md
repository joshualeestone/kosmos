---
pre_challenge: true
method: challenge-loop
branch: signin-8046
diff_hash: 4cbb1b3825064ddd3dec9b4f7eba95982a830611f07276e1857897c8397dccea
validation: passed
subdir_audit: passed
timestamp: 2026-12-03T06:44:06Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8 blind reviews, opus and sonnet alternating (the fleet's 8-round cap)
**Converged:** No: stopped at the 8-round review cap (usage rule, 10-22). No BLOCKER after round 1. Round 8 read the whole branch with nothing marked settled and raised 3 WARNINGs: 1 fixed, 2 recorded with reasons on kosmos#8046.
**Final validation:** Android unit suite (Robolectric) 185/185, 0 failures, and assembleDebug, on 59bb8b7c0a's code (testDebugUnitTest assembleDebug through the machine queue). The web suite does not cover android/. No Mortals run (merge hold, Baron m8991).
**Hash base:** origin/main, the base the PR gate hashes against (as push-8046 did). The reviews covered this branch's own diff over android-shell-8046 (2237ee456a...HEAD); the shell's own commits were reviewed on their own branch.
**Weakest premise:** nothing has run on a phone (no emulator while Josh is active). Layout and TalkBack behaviour are reasoned, not seen.

### Per-Iteration Breakdown
Each round's full ledger is in its commit message under "#### Iteration N". It is summarised here.

#### Iteration 1 (opus)
[BLOCKER] the company page opened with no way back: it opens only when the activity says the App Link is wired (companyReturns).
[BLOCKER] a code carried into the next step: cleared on every step change.
[WARNING] handing the company return back cancelled its own verify: the verify runs in the screen's scope.
[WARNING] a refused device key was never forgotten: forgetKey.
[WARNING] a failed resend left the code step: afterResend.
[WARNING] the review door was never asked again after no answer: try/finally.
[WARNING] keyNotKept was never shown: KEY_NOT_KEPT status (-3).
[NIT] a connect timeout read as "a text may still arrive": now -1.
[NIT] the copied key was not cleared before API 28: an empty clip.

#### Iteration 2 (sonnet)
[WARNING] a rotation reset to the email step and stranded a setup: the step is rememberSaveable (NativeSignIn.save/restore).
[WARNING] a refused code dropped the company pill and the typed code: the company is kept.
[WARNING] any link carrying a pass would be spent: companyPending.
[WARNING] the keyboard was lost after a refused code: focus comes back after busy.
[NIT] back was swallowed while busy; the key drop was not awaited; a failed Send again left steps-sent; a doubled KDoc; a clipboard comment that overclaimed. All fixed.
[NIT] an expired challenge, and a timed-out verify: kept as the iPhone does.

#### Iteration 3 (opus)
[WARNING] the Allow poll could take a code away: it only moves from no computer to one (iOS watchAllow).
[WARNING] companyPending outlived the person walking away: cleared on other answers and on Back.
[WARNING] the system back left the app while a request was out: kept on and ignored.
[WARNING] a 429's wait outlived its address: it ends on a new address and on Back.
[NIT] replayable POST bodies (fixed length now); a stale "Sent again."; iPhone wording; the install link; the terms row tap target; a test that could not fail. All fixed.

#### Iteration 4 (sonnet)
[WARNING] the New to Kosmos address was lost on rotation: saveable.
[WARNING] a request in flight during a recreation loses its answer: configChanges asked of MainActivity on the card.
[WARNING] steps-sent's Send again had no feedback: Sent again. shows.
[WARNING] "I got a code" vanished on rotation or an edit: a saved flag.
[NIT] a cancelled key drop; terms links failing silently; phone not saved; any keystroke ending the wait. All fixed.

#### Iteration 5 (opus)
[WARNING] a 429's wait followed the person to another step: one go(step) for every tap.
[WARNING] "Sent again." showed on a first send: go() clears it.
[WARNING] a resend answered company-only stranded the code step: it goes to the email step.
[NIT] "I got a code" outlived its step; a company return after a forward tap; "a text may still arrive" drawn as a red error. All fixed.
[NIT] the Allow poll through apply(); onWeb unused: recorded.

#### Iteration 6 (sonnet)
[WARNING] an unreadable key failed every sign-in: dropped and made again.
[WARNING] a signing failure read as "check your connection": it is the key's.
[WARNING] errors were not announced by TalkBack: live regions.
[WARNING] the six boxes read badly in TalkBack: one field with a count.
[NIT] the terms row as one checkbox; headings; Back as a button. Fixed.
[NIT] the "asking again" said-no wording, the company pill's place, and a return while busy: recorded.

#### Iteration 7 (opus)
[WARNING] a momentary Keystore failure would drop a good key: it is remade only after a second failed read.
[WARNING] a key that loads but cannot sign is never remade: recorded as a limit.
[NIT] the terms box alignment; a second Sent again. not announced; the tick lost on rotation. Fixed.

#### Iteration 8 (sonnet, whole branch, final)
[WARNING] a company return stayed spendable after the page was abandoned: it expires 15 minutes after opening.
[WARNING] a timed-out verify reads as no answer: recorded, as on the iPhone.
[WARNING] an in-flight request is lost on a recreation: recorded, configChanges asked.
[NIT] a false "if it shows this code" with no code; "a text may still arrive" not announced. Fixed.
[NIT] secrets in saved state; a silent failed key drop; a poll timeout; no tests for the screen glue. Recorded.
