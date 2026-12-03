---
pre_challenge: true
method: challenge-loop
branch: allowlist-8046
diff_hash: f2c7100af81b91adf66256703d079e50600ef3d4d3e72d27c0808bba0823073a
validation: passed
subdir_audit: passed
timestamp: 2026-12-03T15:28:42Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8 blind reviews, one at a time (the fleet's 8-round cap), run 2026-12-02 and 12-03 before this branch was rebased
**Converged:** No: stopped at the 8-round review cap (usage rule, 10-22). No BLOCKER in any round. Round 8 raised 2 WARNINGs: 1 fixed, 1 recorded in the plan.
**Final validation:** Android unit suite 224/224, 0 failures, and assembleDebug, on bfd2726b53's code (testDebugUnitTest assembleDebug through the machine queue, exit 0). The web suite does not cover android/.
**After the reviews:** the branch was rebased onto onetapandroid-9731 (PR #9807), whose own review moved the one-tap flag into the Allow step. One repeating conflict, the Allow poll's signature beside this branch's new helpers, resolved keeping both. No reviewer has read the rebased result; the 224 tests and the build are what cover it.
**Hash base:** origin/main, the base the PR gate hashes against (as signin-8046 did). The reviews covered this branch's own diff over its base.
**Weakest premise:** nothing has run on a phone (no emulator while Josh is active). Two findings rest on how Android's HttpURLConnection reports a 401 and were not seen on a device.

### Per-Iteration Breakdown

#### Iteration 1
[WARNING] AllowList.kt: Skip could be lost or cancel nothing (two threads writing the list). FIXED: atomic updates, the job recorded before it can be skipped.
[WARNING] AllowList.kt: Skip could not interrupt a network call, so the next computer waited. FIXED: the run waits for the row, not the job.
[WARNING] AllowList.kt: an old run could write into a new one. FIXED: each Ask again is a new run seeded with the rows.
[WARNING] NativeSignInScreen.kt: the list did not survive rotation. FIXED: the answers are saved (resumeAllowing).
[WARNING] NativeSignInScreen.kt: Done or Denied could end the step before the list was read. FIXED: the account watch is held from the start of the list.
[WARNING] NativeSignInScreen.kt: Skip's touch target was about 30 dp. FIXED: 48 dp, the clickable's own.
[NIT] the remembered computer; Ask again showing no change at once; an unread field; the cookie line passed unchanged; test gaps. Fixed in later rounds or recorded.

#### Iteration 2
[WARNING] the Allow step could make a new device key. FIXED: KeystoreDeviceKey.kept, a read that never makes one.
[WARNING] the computer that allowed is never remembered (the list is built with remembered = null). RECORDED, still open: Android keeps no last-used computer yet, so it is not asked first and the board may open a computer that did not allow this phone, which then asks once more. In the plan.
[WARNING] the list read retried for ever while holding the watch. FIXED: two failed reads release it.
[WARNING] a 401 was read as not answering. FIXED: a 401 on a handoff is a sign-out and ends the list.
[WARNING] state was written during composition. FIXED: rememberSaveable keyed on the session.
[WARNING] an exception in the run crashed the screen. FIXED: it is that computer not answering; its row is always settled.
[CONVENTION] BoardAllowTest.kt: runner tests that could not fail on the nonce and skip paths. FIXED over rounds 3 to 7 with latched tests and control runs.

#### Iteration 3
[WARNING] a finished list was asked again after a recreation. FIXED: shown again, never asked again without the person.
[WARNING] a test could not fail on the property it was named for. FIXED: control run red with job.join(), green as is.
[WARNING] the rule that holds the account watch was inline and untested. FIXED: NativeSignIn.listHoldsWatch and watchApplies, pure and tested.
[NIT] kept() around boot; a cookie after a cancelled run; TalkBack on a row's change; a detached comment. FIXED. One tap showing the code large on the list: RECORDED in the plan.

#### Iteration 4
[WARNING] an allow arriving after Skip left the row Allowed with no cookie. FIXED: guarded on the whole run, not the ask (control: red with the ask's guard).
[WARNING] the gate's whole Set-Cookie line went into the WebView unchecked. FIXED: rebuilt with the gate's own attributes and a plain-token value.
[WARNING] the match code had no live region. FIXED: a polite live region.
[CONVENTION] tests that never reached the skip recheck, and no late-allow test. FIXED in rounds 4 and 5.
[NIT] the doubled Skip label; cookies never cleared here; sign-in-again rows with no action. Fixed or recorded.

#### Iteration 5
[WARNING] a skipped ask still sent a session request after its nonce call. FIXED: checked after the proof and after each fresh handoff (control: red without the check).
[NIT] Ask again saving from two reads; the coordinator host not a real URL parse. FIXED. A parameter always true; a malformed row dropped where the iPhone rejects the list. RECORDED.

#### Iteration 6
[WARNING] nothing resumed the list on return from a locked phone. FIXED: asked again keeping every answer.
[WARNING] Ask again could be overwritten by the old run's last write. FIXED: a replaced run is retired.
[WARNING] a 401 to a streamed POST could read as no answer. FIXED: HttpRetryException is the server's answer.
[NIT] unbounded body read; test loops with no deadline; backoff values unasserted. RECORDED.

#### Iteration 7
[WARNING] a return to the app re-asked lists that had finished or were still running. FIXED: AllowList.resumeAfterAway resumes only a list still going that lost a computer while away.
[WARNING] no test could fail on the guard that stops an ended run handing a cookie on. FIXED: control red without the guard.
[NIT] Skip's label read twice. FIXED. The old session cookie never sent on a new session post; rows left Waiting after a 401. RECORDED in the plan.

#### Iteration 8 (final, the cap)
[WARNING] a 401 thrown as "No authentication challenges found" read as no answer. FIXED: it is a 401.
[WARNING] a new run can start while the old run's call to the same computer is in flight. RECORDED in the plan: one extra tap, narrow.
[NIT] an unreassigned destructure; a catch that only rethrew. FIXED. An unused overload; an uncapped read. RECORDED.

### Findings by Category
BLOCKER 0. WARNING 26: 24 fixed, 2 recorded and still open (the remembered computer, and a second Allow card in a narrow window). CONVENTION 2 (round reports named 3; the third repeated the second): fixed. NIT: fixed or recorded as listed.
