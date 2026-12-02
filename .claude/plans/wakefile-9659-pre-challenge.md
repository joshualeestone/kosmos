---
pre_challenge: true
method: challenge-loop
branch: wakefile-9659
diff_hash: e3ffaa622b3a962166897ca63b775a3e8fca75b560c6018d159764dc085b6730
validation: focused
subdir_audit: passed
timestamp: 2026-12-02T01:24:03Z
iterations: 7
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 7
**Converged:** Yes: round 7 found no BLOCKER and no WARNING; its nits are fixed or decided below.
**Total findings:** 0 BLOCKERs, 8 WARNINGs, 0 CONVENTIONs, about 20 NITs

Validation is focused (Splinter 11-30), on head 51f4e44376 rebased onto main 8a9f76c7b9, at normal priority: the 6 test
files that read taskwake (58 tests, 0 failed) and yarn test:pre-pr (522 tests, 0 failed, 1 skipped); by hand also
cli.task-show-8202, cli.task-listmarks-render-9203 and cli.task-8734 (67 tests across all seven, 0 failed). Every
security rule has a mutant that its own test catches (recorded per round in the plan).

### Per-Iteration Breakdown

#### Iteration 1
- [WARNING] a `..` through a hidden folder or Library told whether that folder existed --> FIXED (rounds 1 to 6 refined how)
- [WARNING] a link on the way answered differently by whether its target existed --> FIXED (one refusal; same words at the check)
- [NIT] trailing slash, drive path on a Mac, test gaps, wording --> FIXED

#### Iteration 2
- [WARNING] the Mac CLI's `$PWD/./notes.md` was refused --> FIXED (tidy by text before any read)
- [WARNING] stored #8669 wakes with untidy paths would go silently dead --> FIXED (stored wakes keep #8669's shape rule)
- [NIT] a removed folder, a refused read, lstat at appearance --> FIXED

#### Iteration 3
- [WARNING] tidying `..` by text watched a different file after a link --> FIXED (`..` left to the real path)
- [NIT] a refused read while waiting; Windows 8.3 short names --> FIXED

#### Iteration 4
- [WARNING] an EXISTING file through `.ssh/..` told whether `.ssh` existed (main's oracle, reopened) --> FIXED, then refined in 5

#### Iteration 5
- [WARNING] the text check was bypassed by letter case, a link into home and a link into Library --> FIXED (each `..` judged by the real path before it)

#### Iteration 6
- [WARNING] `cd sub; ../todo.md` for a file not made yet was still refused (the card's own bug) --> FIXED (`<folder>/..` replaced by its real parent)

#### Iteration 7
No BLOCKER, no WARNING.
- [NIT] a link kept in a hidden folder told apart from a missing one; a `..` after a file; one read of the real path; path.join --> FIXED
- [NIT] no route-level test for "to be made" --> DECIDED (views compute the words before paths are removed)

### Strengths
- [STRENGTH] One refusal sentence (CANNOT_WATCH) for every no, tested with each forbidden place present and absent.
- [STRENGTH] A not-yet-made file never spends its wake, and is judged again by its real path when it appears.

### Disclosures
- Decided outside this card (main's behaviour): the System Settings sentence can show a protected folder exists; the disk is read before the home check for paths outside home; Windows has no AppData rule.
