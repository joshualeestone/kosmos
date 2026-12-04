---
pre_challenge: true
method: challenge-loop
branch: dupstamp-9859
diff_hash: 872fd4d1f394d7a53965c1ae2c91178c54dbaf258438fc72f35a055cc4dcfb57
validation: passed
subdir_audit: passed
timestamp: 2026-12-04T04:29:07Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

Card kosmos#9859, stacked on wnstamps-9841 (#9844). Six blind rounds, alternating Opus and Sonnet, each over the whole branch against origin/wnstamps-9841. Round 6 found no BLOCKER, WARNING or CONVENTION: converged. 26 findings: 22 fixed, 2 kept with reasons, 2 deferred (NITs).

The branch: stampShipped stamps a carried note only when its title is one note's alone on the platform (in the pool now and at the build's commit) and it is the same note (same since and line), or when it was shown on this platform in an earlier release (stamped from that record). Others are named: ambiguous, olderReworded (first stamp, with before-stamps as the value to set), held.

Validation: pre-PR selection on the final head, 77 files, 710 tests, 709 pass, 0 fail, 1 skipped; no shell guards selected. Each fix was mutation-checked: undoing it turns a test in tools.whats-new-pool-dup-9859.test.js red.

#### Iteration 1 (Opus): 1 BLOCKER, 3 WARNING, 1 NIT
- [BLOCKER] markShown marks two same-titled notes shown, so the late twin files early. Fixed by finding: readPool already refuses a title twice ("appears twice", #5711), so it cannot reach the real paths; a control test pins that.
- [WARNING] A title reused by a new note after a rename, since equal to the release, stamped early. Fixed: same-note check against the commit's note.
- [WARNING] Duplicates counted only in today's pool. Fixed: also in the pool at the commit.
- [WARNING] "(stamp by hand)" loops back to the same refusal. Fixed: names the hand edit in release/whats-new-pool.json.
- [NIT] Held twin implied as a candidate. Fixed with the held rule.

#### Iteration 2 (Sonnet): 4 WARNING, 2 NIT
- [WARNING] since alone is not proof (a split can copy it). Fixed: since and line.
- [WARNING] Dead since checks after the identity check, untested. Fixed: removed; test retitled.
- [WARNING] A carried note now held left silently. Fixed: the held list.
- [WARNING] First-stamp ambiguous old note loses before-stamps. Fixed in iteration 3.
- [NIT] Per-platform pair test title. Fixed.
- [NIT] missing uses an unfiltered set. Kept: predates this branch.

#### Iteration 3 (Opus): 2 WARNING, 1 CONVENTION, 3 NIT
- [WARNING] First-stamp old reworded note files under every later build. Fixed: olderReworded with before-stamps.
- [WARNING] Wording false for shown notes. Fixed.
- [CONVENTION] Plan contradicted code (line match). Fixed.
- [NIT] Doc omitted edited notes. Fixed. [NIT] held wording. Fixed. [NIT] the shipped note may have another title. Fixed in the words.

#### Iteration 4 (Sonnet): 3 WARNING, 4 NIT
- [WARNING] Windows wording false for a Mac-shown note. Fixed: per-platform words.
- [WARNING] olderReworded wording false for shown notes. Fixed.
- [WARNING] A reworded shown note lost its shownIn stamp. Fixed: shown-here exemption.
- [NIT] Plan numbers uncited. Fixed. [NIT] held-twin test title. Fixed. [NIT] Windows words untested. Fixed. [NIT] undefined line vs empty. Fixed.

#### Iteration 5 (Opus): 1 BLOCKER, 2 WARNING
- [BLOCKER] The shown-here exemption stamped a reused title shown in this release or later with this version (early). Fixed: exemption only for shownIn older than this release; tests for both.
- [WARNING] Comments and plan contradicted code. Fixed.
- [WARNING] held listed under ambiguous when reworded; wording false for held/shown. Fixed: held first; words say a pending one.

#### Iteration 6 (Sonnet): 0 BLOCKER, 0 WARNING, 0 CONVENTION, 4 NIT
- [NIT] Doc lacked the shown exception. Fixed.
- [NIT] held wording. Fixed.
- [NIT] A first-stamp note with a changed since, still older than the floor, gets no before-stamps hint. Deferred: late, tolerated; rare (no changed since in the history replayed in iteration 3).
- [NIT] Coverage gaps. Fixed: list assertions and a duplicated shown title test.
