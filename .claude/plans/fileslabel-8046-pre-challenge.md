---
pre_challenge: true
method: challenge-loop
branch: fileslabel-8046
diff_hash: e927b6a96d51bdbb4f9f71c783986af89eb8738a5b2e2b096f88c74afb3f558e
validation: passed
subdir_audit: passed
timestamp: 2026-12-09T10:12:53Z
iterations: 7
converged: true
---

## [CHALLENGE-LOOP] Summary

7 iterations, reviewers blind and diffing against the shell tip f5af530cba (android-shell-8046 after filemenu #10492),
under Splinter's 8-round cap. Rounds 1 and 2 ran on 2026-12-08 (round 2: nits only). Johnny's second filemenu NIT
(CopyMenu card actions) then changed code, so the loop went on: rounds 3 to 7 on 2026-12-09, alternating sonnet and
opus. **Converged** at iteration 7 (nits only, each deferred below with its reason). No BLOCKER in any round.

Validation: Gradle `:app:testDebugUnitTest` through queued-heavy after every code change, last at 5cfc7d5175:
65 suites, 885 tests, 0 failures, 0 errors, with fileCardSpokenPutsTheLabelFirstWithOneStop and
filesRowSpokenSaysWhoWhenTheWordsAndHowManyFiles in the results. The commits after it are the plan and the evidence.

Device read (TalkBack 15, read-only API 35 AVD, port 5600, no sign-in, through queued-heavy; evidence in
android/evidence/fileslabel-8046): the label sits on the focused node in both fixture cases (words, and files only),
and swipes show nothing between the label and the cards and no stop for the time line. Speech itself was not captured
on this run; the README and the plan say so.

### Per-Iteration Breakdown

#### Iteration 1 (opus, 2026-12-08)

- [WARNING] "not sent" read twice (in the label and on the line under the cards) --> FIXED (the reason goes into the label and the line is cleared)
- [NIT] two copies of the words-for-speech code --> FIXED (one spokenWords for the bubble and the files row)

#### Iteration 2 (sonnet, 2026-12-08)

- [NIT] plan wording for the reason and blank words --> FIXED (plan)

#### Iteration 3 (sonnet)

- [NIT] double stop when a reason ends in "." and the label leads a card --> FIXED
- [NIT] no test for a reason with nothing not sent --> FIXED (test)
- [NIT] words of only marks draw an empty bubble --> DEFERRED (same as bubbleSpoken; rare)
- [NIT] text rows' not-sent line still its own stop --> DEFERRED (out of scope, unchanged)

#### Iteration 4 (opus)

- [CONVENTION] spokenWords KDoc claimed tables read by rows --> FIXED
- [NIT] first-card join untested and only handled "." --> FIXED (Chat.fileCardSpoken, tested; . ? !)
- [NIT] reason joined raw --> DEFERRED (plan: said as Android's line draws it)

#### Iteration 5 (sonnet)

- [WARNING] comma after words that end in their own stop ("Done., 2 files") --> FIXED (plan records the change from the iPhone's join)
- [NIT] stale comment on the reply line --> FIXED
- [NIT] blank reason said as ". " --> FIXED (test)
- [NIT] isBlank on raw words vs spoken words --> DEFERRED (rare, harmless)

#### Iteration 6 (opus)

- [WARNING] no Compose test for where the label goes --> DEFERRED (no Compose test harness in the app's unit tests; the device read checks it; plan)
- [CONVENTION] label KDoc read as full iPhone parity --> FIXED (names where Android differs)
- [NIT] ellipsis or a stop inside a closing quote --> FIXED (endsInStop, tested)
- [NIT] no test of the label composed into the first card --> FIXED (test)
- [NIT] reason not sentence-cased, CopyMenu KDoc stale wording --> DEFERRED (plan decision; not wrong)

#### Iteration 7 (sonnet)

- [NIT] colon or dash not treated as a stop --> DEFERRED (matches the iPhone; cosmetic)
- [NIT] words of only marks --> DEFERRED (repeat of iteration 3)
- [NIT] blank (not null) notSent --> DEFERRED (callers pass a phrase or null)
- [NIT] reply head outside the label --> DEFERRED (plan decision)

Converged: iteration 7 raised nothing above NIT and nothing new that needed a fix.

### Ledger

- Iteration 1: 2 found
- Iteration 2: 1 found
- Iteration 3: 4 found
- Iteration 4: 3 found
- Iteration 5: 4 found
- Iteration 6: 5 found
- Iteration 7: 4 found
- Total: 23 findings, 13 fixed, 10 deferred with reasons, 0 asked
