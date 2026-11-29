---
pre_challenge: true
method: challenge-loop
branch: unreadbox-9398
diff_hash: 3c0ea99ba0e13a53137e3ea318a1ee06e5041e5a0182e56fbcb6ad096ae3d36f
validation: passed
subdir_audit: passed
timestamp: 2026-11-29T17:26:16Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** Yes. Round 8 (whole branch, nothing marked settled) found no bug; one wording nit fixed, three nits deferred below.
**Findings:** counts are kept per round below; the plan's "Why this shape" section records the five privacy leaks and how each changed the design.

**Validation:** full suite on this Mac at 9b6ab46850 (rebased on a9ed839075): node 32,255 tests, 31,657 pass, 0 fail, 0 cancelled, 598 skipped; shell shards 1-4 all passed; rc 0. Tree clean.

**Measurements:** card #9398 and comment 7258541981; the six losses on Mortals all had a SessionStart row 4.7 to 9.9 s before placement (plan).

#### Iteration 1
- [WARNING] A never-turned screen can still hold the person's words (their prompt, a welcome name). Fixed (superseded by later rounds).
- [NIT] Wrapped rows defeat the redactor; 'not-pressed' not kept; async path untested; test 2 reused state. Fixed.
- [NIT] Held and retried rows rebuild delivery without confirm. Deferred, stated in the plan.

#### Iteration 2
- [WARNING] Organization name on the start-up panel and short message pieces beside a border leaked through the deny-list. Fixed by moving to an allow-list (superseded).
- [WARNING] Two tests could not fail (rows cut before redaction ran). Fixed.

#### Iteration 3
- [WARNING] Short items of a numbered list the person sent were logged as options. Fixed (superseded).

#### Iteration 4
- [WARNING] Option rows can name a client folder or a person, which the redactor does not remove. Fixed by copying no screen text at all.

#### Iteration 5
- [WARNING] Option numbers are screen text (a list can spell a phone number). Fixed: count, order and selected position only.
- [NIT] Label regexes fired on substrings. Fixed (labels later removed).

#### Iteration 6
- [WARNING] The screen cannot tell a dialog from Claude Code's echo of a line it took, and the word labels fired on prose. Fixed: labels dropped, one turn look 20 s later added.

#### Iteration 7
- [WARNING] A record that cannot say was read as "went". Fixed: three-way line, with a test.
- [NIT] Lines could not be paired; wording over-claimed; round count wrong in a comment. Fixed. Reused names and log volume stated in the plan.

#### Iteration 8
- No bugs.
- [NIT] "this line or a later one" too narrow. Fixed ("a line went, this one or another").
- [NIT] An agent before its SessionStart row gets only the bare line. Measured not to apply to the six losses; stated in the plan.
- [NIT] ">" counts as an option marker but never as selected. Deferred: it omits the selection, says nothing false.
- [NIT] No test pins the timer's unref. Deferred: only an exit delay would show it.
