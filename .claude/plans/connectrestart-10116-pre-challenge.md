---
pre_challenge: true
method: challenge-loop
branch: connectrestart-10116
diff_hash: 161c99c582d3ff37d82b824c9ca6fd37740e770df73fe81968308e9ba03e87f6
validation: passed
subdir_audit: passed
timestamp: 2026-12-05T22:07:50Z
iterations: 8
converged: true
---

# kosmos#10116 challenge-loop proof

Eight blind review rounds, each a fresh agent given the branch and the plan, never the previous findings.

| round | serious | what it found (fixed in the commit named) |
|---|---|---|
| 1 | yes | dictation flag never cleared; a failed restart never retried; loop flag stuck; ticket fragment kept; bar wording; a loose test (aff0c200c0) |
| 2 | yes | the reopen dropped the board's place (query keys); conversation mode; front-window wait; downloads; record deletion (a0a197f9ae) |
| 3 | no | minor: the app's own microphone, a put-away window, came-back loop, conditional bar words (8dab9e53f4) |
| 4 | yes | a call or presentation with no input; time asleep; a closed window waited forever; reading aloud said "would lose" |
| 5 | yes | microphone check counted sound going out; one log reason for six causes; came-back marker stuck for good; Cmd-H |
| 6 | yes | came-back refused every later version; a permanently busy Mac promised forever |
| 7 | yes | the 24-hour ceiling stopped the loop for good and counted the wrong thing |
| 8 | no | minor: the ceiling ignored page waits (other computer off); fixed; the rest was tests and wording |

Stopped at round 8 (the cap): its only behaviour finding was minor, and was fixed with its pin perturbed.

## Validation
- Update self-test 62 rows; every Mac app self-test the bundle runs; the display-held-awake reading measured on this Mac with a control.
- 58 related test files, 1344 tests, after rebasing onto origin/main 1966f2e914; repo-wide lints in that set; the browser-check surface gate.
- Each new guard perturbed and its test failed: dictation hold, the last decision's reads, the came-back guard, the ceiling, the page-wait feed.

## Not measured (to check on the served app in connect mode before the card closes)
A real microphone in use; whether a page in a window that starts closed loads and answers; whether the computer's sign-in survives the reopen.

## Iteration 1
- [BLOCKER] VOICE.listening never cleared: a dictation that ended held every later restart. Fixed: VOICE.btn.
- [BLOCKER] A failed connect restart was never retried. Fixed.
- [WARNING] The loop flag stuck in decide; the kpt ticket fragment was kept; the bar wording; a loose test regex. Fixed.

## Iteration 2
- [BLOCKER] The reopen dropped the board's place (it lives in the query). Fixed: the six place keys kept.
- [WARNING] Conversation mode not held; front-window idle; downloads; record deletion and synchronize. Fixed.

## Iteration 3
- [NIT] The app's own microphone, a put-away window, the came-back loop, conditional bar words, log wording. Applied.

## Iteration 4
- [BLOCKER] A call or presentation with no input could be restarted. Fixed: display assertion and microphone checks.
- [WARNING] Time asleep counted as away; a closed window waited forever; reading aloud said "would lose". Fixed.

## Iteration 5
- [BLOCKER] The microphone check counted sound going out (headsets). Fixed: per-process input.
- [WARNING] One log reason for six causes; the came-back marker stuck for good; Cmd-H came back closed. Fixed.

## Iteration 6
- [BLOCKER] A came-back process refused every later version. Fixed: refuse only the version it was for.
- [WARNING] A permanently busy Mac promised a restart forever. Fixed: 24-hour ceiling.

## Iteration 7
- [BLOCKER] The ceiling stopped the loop for good and counted input and sleep. Fixed: words only, uptime, unused only.
- [NIT] Untested clock inputs; wake observer and occlusion pins. Fixed.

## Iteration 8
- [WARNING] The ceiling ignored waits on the page (the other computer switched off). Fixed, pin perturbed.
- [NIT] Repeated system reads per poll; the Cmd-H-in-the-Dock plan line. Plan fixed; the reads left as they are (cheap, every 30 s).

## Final ledger
Converged at iteration 8: no BLOCKER found in the last round.
