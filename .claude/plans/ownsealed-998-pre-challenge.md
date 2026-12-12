---
pre_challenge: true
method: challenge-loop
branch: ownsealed-998
diff_hash: 707d877cd55be10c942af71aabac55eb418fcabd7f7343191515fe91ef9a952d
validation: focused (the 11 own-room and federation test files, 428 tests; the guards; the owncode browser check in Chromium and WebKit; the wire proof both ways, sealed on this branch 65/65 and unsealed on main 65/65; CI runs the whole suite and the 26 browser checks the page diff selects)
subdir_audit: passed
timestamp: 2026-12-11T22:08:05Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 6
**Converged:** Yes

#### Iteration 1 (opus, blind)
- [WARNING] a computer waiting in an old room by an unsealed code read as sealed --> FIXED, it is told to share again from the first computer
- [WARNING] an owner room with guests from before sealing would get a key under its guests --> FIXED, refused with its own words
- [WARNING] the settings hint promised sealing on every project --> FIXED, the room line names the two presses
- [WARNING] the once-only line could be marked though never written, or go to a link that is not the project's own --> FIXED, tested with stubs
- [NIT] Share it again vanished after a network failure; the share-again note said too much --> FIXED

#### Iteration 2 (opus, blind)
- [WARNING] a guest room with a lost key got a new key instead of waiting --> FIXED, sealed-waiting is back
- [NIT] the old-code words, and a test for the invite order --> FIXED

#### Iteration 3 (opus, blind, runtime path traced)
- [WARNING] a guest room whose room record was lost read as never invited --> FIXED, any sign of guests keeps it waiting; test fails with the check removed
- [NIT] share-again words, a deleted project at start-up, the epoch bound, two comments --> FIXED

#### Iteration 4 (sonnet, blind, every owner link state)
- [NIT] each sign of guests had no test of its own --> FIXED, one each with a control
- [NIT] wording --> FIXED

#### Iteration 5 (opus, blind, whole branch, last round)
- [WARNING] the wire proof's control counted key frames as posts --> FIXED, post envelopes only; rerun 65/65 with 4 for 4
- [NIT] one post had no random part; the listener stayed seated for later counts; plainer words --> FIXED
- mutation checks by the reviewer: main's unsealed check put back fails a test in two files; the guestsSealed sign removed fails its test

#### Iteration 6 (sonnet, blind, after the rebase over the Kosmos+ privacy box)
- the box's own-computers line now says only projects shared before this update are not end-to-end encrypted, until Share it again; checked true for a new own room, an old one before and after Share it again, and a project shared with a person first
- render-voice-4409 P20 pins the new sentence; it and render-owncode-4649 pass locally
- [NIT] the Share it again button shows after Add your other computer is pressed; "in its settings" leaves that step out --> KEPT, the press is in the same settings section and the room line names both presses

The plan, .claude/plans/ownsealed-998.md, records what was kept and why, round by round.
