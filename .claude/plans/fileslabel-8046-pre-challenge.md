---
pre_challenge: true
method: challenge-loop
branch: fileslabel-8046
diff_hash: 02116a65cef98da667f2f10a695db11a2aa5332a42b617fd1ec78b3c16806612
validation: passed
subdir_audit: passed
timestamp: 2026-12-09T23:14:16Z
iterations: 11
converged: true
---

## [CHALLENGE-LOOP] Summary

Two loops, reviewers blind, alternating sonnet and opus, under Splinter's 8-round cap per loop.

The first loop (7 iterations, 2026-12-08 and 12-09, against the shell tip f5af530cba) converged at iteration 7 with
nits only; its rounds are kept below as they were.

The branch was then rebased onto the shell tip 4ef8187ad7 (tables, waypill and tablelinks merged), with conflicts in
ChatLogic.kt, ChatLogicTest.kt and ChatScreen.kt's CopyMenu. The code moved: the files row's words now go through
slice H's ChatMarkdown.messageSpoken (a table read by its rows), and CopyMenu keeps both the table's links action and
the atPress card actions. tablelinks also brought Compose's test rule over Robolectric, which was the stated trigger to
write the Compose wiring test deferred in iteration 6, so ChatFilesLabelTest was written. A second loop of 4 iterations
ran on the rebased code and **converged** at its iteration 4 (no BLOCKER, no WARNING, its one CONVENTION a repeat of a
deferred one). No BLOCKER in any round of either loop.

Validation: Gradle `:app:testDebugUnitTest` through queued-heavy after every code change, last at e36a88ce41 (the
commits after it are the plan and the evidence note): 69 suites, 925 tests, 0 failures, 0 errors, ChatFilesLabelTest (5 tests) in the results.
Negative controls, each run through queued-heavy and the code restored after: with Bubble's table path ignoring the
given label, exactly the table test failed; with the two lines under the cards left readable, exactly the three tests
that check them failed.

Device read (first loop, at 5cfc7d5175, evidence in android/evidence/fileslabel-8046): label on the focused node in
both fixture cases; speech itself not captured, as the README says. 5cfc7d5175 predates the rebase and is no longer
an ancestor; the read was not repeated after it, and the Compose tests now check the same placement on the semantics tree.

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

#### Iteration 8 (post-rebase 1, sonnet)

- [WARNING] a table above the cards would be labelled twice (outside and inside Bubble) --> FIXED as a change, measured not reproduced first (one description on the node before the change); the label now goes in as Bubble's spoken; Compose test holds each node to one description; negative control red
- [WARNING] words that are blank but non-empty disagree between bubble and label --> DEFERRED (not a bug: both trim; checked in ChatFiles.wordsShown and filesRowSpoken)
- [WARNING] not-sent reason lost when a row has no cards --> DEFERRED (not a bug: the branch requires files)
- [NIT] colon gets a comma after it --> FIXED in iteration 9
- [NIT] quote set, wrapper naming, remember keys --> DEFERRED (harmless)

#### Iteration 9 (post-rebase 2, opus)

- [WARNING] time-line check cannot tell cleared from never drawn --> FIXED (test tag inside the cleared semantics; drawn-and-silent check; negative control red)
- [WARNING] no screen test of the not-sent line --> FIXED (test)
- [CONVENTION] files-only expected string optional on its meta --> FIXED (exact string)
- [NIT] colon, semicolon or comma before the count; blank notSent --> FIXED (tested)
- [NIT] whole not-sent phrase lowercased; scope not cancelled --> DEFERRED (iPhone parity) / FIXED

#### Iteration 10 (post-rebase 3, sonnet)

- [CONVENTION] tag constants split wordsShown from its KDoc --> FIXED
- [CONVENTION] tag constants in the board package --> DEFERRED (one place beside wordsShown)
- [NIT] files-only unsent row and lead card actions untested on screen --> FIXED (tests; an own unsent row offers no card actions, as its menu offers none)
- [NIT] full-width stops --> DEFERRED (Latin only, as the iPhone)

#### Iteration 11 (post-rebase 4, opus)

- [CONVENTION] tag constants in the board package --> duplicate of iteration 10, deferred there
- [NIT] colon inside closing quotes; reason ending in a colon; reason not sentence-cased; lead card actions compared loosely; iPhone join differs --> DEFERRED (rare and read as one pause; plan decision; iPhone follow-up)

Converged: iteration 11 raised no new BLOCKER, WARNING or CONVENTION.

### Ledger

- Iterations 1 to 7 (first loop): 23 found, 13 fixed, 10 deferred
- Iteration 8: 5 found
- Iteration 9: 5 found
- Iteration 10: 4 found
- Iteration 11: 2 found (1 duplicate)
- Total: 39 findings, 21 fixed, 17 deferred with reasons, 1 duplicate, 0 asked
