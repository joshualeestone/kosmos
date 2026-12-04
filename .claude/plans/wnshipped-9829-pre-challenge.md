---
pre_challenge: true
method: challenge-loop
branch: wnshipped-9829
diff_hash: 6474ebb13cedc8718937241b19e723bce5196481270d9596415f768d32ccb031
validation: passed
subdir_audit: passed
timestamp: 2026-12-04T00:17:16Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8, reviewer models alternating (Opus rounds 1, 3, 5, 7; Sonnet rounds 2, 4, 6, 8), each blind and whole-branch, nothing pre-cleared.
**Converged:** No. Stopped at the 8-round cap (Splinter's standing usage rule of 2026-10-22: past 8 only with a BLOCKER, leftovers to a follow-up card). No round found a BLOCKER after round 1; round 8 found 0 BLOCKER, 3 WARNING, 1 CONVENTION, 2 NIT. The two WARNINGs not fixed are deferred to a follow-up card with reasons below.
**Total findings:** 61 (1 BLOCKER, 32 WARNINGs, 5 CONVENTIONs, 23 NITs)
**Fixed:** 53 | **Deferred:** 3 | **Kept as decided (reason recorded):** 5 | **Asked (awaiting user):** 0

### Validation
- The repo's own pre-PR selection (tools/pre-pr-tests.js, run from the worktree) on a43a814d5e, the final code: 76 test
  files, 688 tests, 687 pass, 0 fail, 0 cancelled, 1 skipped. The six shell guards it names all exit 0.
- The 8 What's New and release-notes test files: 109 tests, 0 fail.
- Mutation checks, every one red and then restored, across rounds 2 to 8: the floor rule, the before-stamps marker, the
  shown-earlier stamp, the Windows lastProdWin fallback, the held-carried filter, the sort, every `stamp` refusal, the
  full-sha and served-commit ref checks, the unreadable-prod refusal, the from-history ref check, every stamp message
  (mac and Windows hints, the late lines on both platforms, the missing and never-shown title lists, the floor-dependent
  never-fetched words), and filedUnder's shown-note guard.
- Measured on the real pool: the first real stamp (0.8.43 over 0.8.42, prod's commit c9f6bbdf43) stamps 8 notes and
  marks 303 older; none of the 11 notes written as 0.8.42 was in the 0.8.42 build (read at 40d8b114d5).
- Controls against main: the new release-notes tests fail on main's filedUnder (notes filed under since).

#### Iteration 1 (Opus): 1 BLOCKER, 3 WARNING, 3 NIT
- [BLOCKER] Fixed. A Windows build after a Mac promote filed notes under a release Windows never had: filedUnder now reads Windows' own stamp and lastProdWin.
- [WARNING] Fixed. Held items were stamped: stamps come from notesFor at the build's commit, so only carried notes.
- [WARNING] Fixed. No way to stamp a release recorded by hand: the `stamp` command.
- [WARNING] Fixed. `shown --promoted --from-history` recorded a promote without stamping: it stamps.
- [NIT] Fixed x3: wording and usage.

#### Iteration 2 (Sonnet): 2 WARNING, 3 NIT
- [WARNING] Fixed. A note shown in an earlier release was stamped late: it is not stamped with this release.
- [WARNING] Fixed. The CLI success paths had no test: tests through main(argv, root).
- [NIT] Fixed x3.

#### Iteration 3 (Opus): 5 WARNING, 4 NIT
- [WARNING] Fixed. A moving floor stamped old notes with every release: a fixed per-platform floor (stampsFloor).
- [WARNING] Fixed. readPool accepted any shipped value: strict validation of shipped and stampsFloor.
- [WARNING] Fixed x3. Printed commands that could not run: real values, --after only when known.
- [NIT] Fixed x4.

#### Iteration 4 (Sonnet): 4 WARNING, 3 NIT
- [WARNING] Fixed. Old notes carried by the first stamp were filed under it: the "before-stamps" marker.
- [WARNING] Fixed. --after accepted after the first stamp and at or below the floor: refused.
- [WARNING] Fixed x2. Stamp hints on automatic paths and with placeholder values: only on hand paths, with real values.
- [NIT] Fixed x3.

#### Iteration 5 (Opus): 6 WARNING, 1 CONVENTION, 2 NIT
- [WARNING] Fixed. A build refusing after its sync dropped the stamp message for good: the refusal carries it.
- [WARNING] Fixed. A note renamed between cut and promote was silently unstamped: named in the message.
- [WARNING] Fixed in part. The first stamp marks a note first released then as before-stamps: titles named; premise recorded in the plan.
- [WARNING] Fixed. `stamp` did not check --ref: package.json at it must name the version (tightened in rounds 6 and 7).
- [WARNING] Fixed. The unreadable-commit hint looped: it says what happens if the commit is never fetched.
- [WARNING] Fixed. Four messages had no test: each pinned, mutation-checked.
- [CONVENTION] Fixed. Stale comments and docs (releasing.md, windows/RELEASING.md).
- [NIT] Fixed x1 (Windows late line). Kept x1: printed `<...>` placeholders, the repo's existing form.

#### Iteration 6 (Sonnet): 3 WARNING, 1 CONVENTION, 4 NIT
- [WARNING] Fixed. package.json cannot tell a build from a later main commit (the 0.8.43 build is 7 commits past its bump, on main): full sha, and prod's manifest commit while prod serves it.
- [WARNING] Kept as decided. An unreadable first stamp makes the next release's own notes one release late: late, never early; recorded in the plan.
- [WARNING] Kept as decided. A note written in the floor release and shipped in it is stamped late: measured not to occur on today's pool (0 of 11); late, never early.
- [CONVENTION] Kept as decided. "review N" tags in comments: the repo's existing form (engine/remote.js).
- [NIT] Fixed x4: no unusable command for a first-ever release, one windows-only predicate, docs grammar, notesFor doc.

#### Iteration 7 (Opus): 6 WARNING, 2 CONVENTION, 2 NIT
- [WARNING] Fixed. A note shown in a release recorded without a stamp filed under an older since (early): stamped with the release that showed it.
- [WARNING] Fixed. `shown --from-history` stamped from an unchecked ref (early): the same ref check; on failure it records the promote and stamps nothing.
- [WARNING] Fixed. The served-commit check skipped silently when prod could not be read: it refuses.
- [WARNING] Fixed. Only 20 titles named: every stamped title, and every marked one never shown.
- [WARNING] Fixed. The never-fetched wording was wrong once a floor exists: worded by floor.
- [WARNING] Fixed. The Windows late line had no test: pinned.
- [CONVENTION] Fixed. The header usage block lacked `stamp`, shipped and stampsFloor.
- [CONVENTION] Fixed from here on. Commit subjects now use `<branch> -- <message>`.
- [NIT] Fixed. Usage line showed --after as required.
- [NIT] Kept as decided. `shown --none` prints a placeholder ref: the refusal that sends a person there prints the real sha.

#### Iteration 8 (Sonnet, final, whole branch): 3 WARNING, 1 CONVENTION, 2 NIT
- [WARNING] Fixed in part, rest deferred. A release recorded with an unreadable commit marks its window's notes shown, and with a floor a shown unstamped note files under since, which can be early. The message now says so truly. Deferred: a provisional stamp at record time (a design change, follow-up card).
- [WARNING] Fixed. filedUnder's shown-note guard was unpinned: a test, mutation-checked.
- [WARNING] Deferred. A manifest with a short app.commit would print a `stamp --ref` the full-sha check refuses. Prod's manifests carry 40 characters today (0.8.43: c9f6bbdf4361b4a6ec8f8cc53a7d63c29b48e404); follow-up card.
- [CONVENTION] Fixed. Doc comments sat above the wrong functions; the stampShipped return shape was stale.
- [NIT] Fixed. The --none and --from-history hints offered --after for a release that may not be the one before: gated on nextPatch as stampHint is.
- [NIT] Deferred. A redundant platform filter in stampShipped (carried is already per platform): harmless, follow-up card.

### Final Ledger
| # | Round | Severity | Finding | Outcome |
|---|---|---|---|---|
| 1 | 1 | BLOCKER | Windows build files notes under a release Windows lacked | Fixed |
| 2 | 6 | WARNING | Unreadable first stamp makes next release's notes late | Kept (late, never early) |
| 3 | 6 | WARNING | Floor-release note stamped late | Kept (measured 0 of 11) |
| 4 | 6 | CONVENTION | review N tags | Kept (repo form) |
| 5 | 5 | NIT | `<...>` placeholders | Kept (repo form) |
| 6 | 7 | NIT | --none placeholder ref | Kept (refusal prints sha) |
| 7 | 8 | WARNING | Shown unstamped note after an unreadable record | Message fixed; provisional stamp deferred |
| 8 | 8 | WARNING | Short manifest commit | Deferred (prod carries 40) |
| 9 | 8 | NIT | Redundant platform filter | Deferred |
| 10 | 5 | WARNING | First stamp marks a newly released old note | Titles named; premise in plan |
| - | all | - | every other finding listed above | Fixed |

### Weakest premises (from the plan)
- Two promotes before one build stamp the first release's notes one release late (never early); the message says so.
- The first stamp cannot tell a note written in the floor release and shipped in it from one shipped later.
- After prod moves on from V, `stamp` can no longer check a ref against prod's manifest.
