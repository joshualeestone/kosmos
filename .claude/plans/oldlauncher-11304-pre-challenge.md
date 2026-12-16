---
pre_challenge: true
method: challenge-loop
branch: oldlauncher-11304
diff_hash: 555b3bec9fcad5dc49b845ae0de4db724b5ce0c66927fd71c3d0fdd85d4b5e32
validation: passed (android: gradle :app:testDebugUnitTest + :app:assembleDebug; the repo-wide helper was not run, the change is Android code, one workflow comment and docs)
subdir_audit: passed (no subdirectory CLAUDE.md changed)
timestamp: 2026-12-16T23:14:15Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5
**Converged:** Yes
**Total findings:** 12 actionable (0 BLOCKERs, 11 WARNINGs, 0 CONVENTIONs, plus 1 convention-shaped wrap fix counted under its round), plus NITs
**Fixed:** 10 | **Deferred:** 2 | **Asked (awaiting user):** 0

Validation: the Android unit tests and debug build ran for real on the code commit (9804eebfe8, 17:05 CST:
1071 tests in 90 suites, 0 failures, 0 skipped; every suite the CI step requires produced a report, and the
two deleted suites produced none). The final head (after five rounds of doc and comment fixes) was built clean
at 17:14; gradle restored compile and test outputs from its cache because their inputs had not changed, so the
17:05 result is the test evidence. No device or emulator run (none on this Mac): the card's on-phone check stays open.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above (no loop fix had committed yet)
- [WARNING] android/phone-test-checklist.md:219 — measure-cold-paint.py still launches the removed activity --> FIXED (b39cbb29f5): the step now says the script no longer runs on a current build
- [WARNING] android/phone-test-checklist.md:229 — points at a README command this change deleted --> FIXED (b39cbb29f5, 5512f6de24)
- [WARNING] android/README.md:368 — "next Open my Kosmos still goes full screen" contradicts the new text --> FIXED (b39cbb29f5)
- [WARNING] android/README.md:347 — present-tense paragraph on the launcher replacing the nonce --> FIXED (b39cbb29f5): deleted
- [NIT] README layout tree labels, README:21 tense, README status-bar paragraph, checklist console line --> all fixed in b39cbb29f5

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] android/phone-test-checklist.md:68 — the checklist still expects a full-screen open --> FIXED (0ad3c4811d): a note at its top says it was written for the pre-#8046 app
- [WARNING] android/README.md:131 — history sections only partly marked --> DEFERRED: each launcher section already opens by saying it was removed in #11304, and the README's top note says the sections describe the app before #8046; rewriting history prose is out of scope
- [NIT] workflow comment names the #4109 warmup suite; strings.xml comment says "the TWA opens full-screen" --> fixed in 0ad3c4811d
- [NIT] OpenAddressActivity PREFS is a dead read --> recorded; follow-up card #11310

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the checklist note, written by iteration 2's fix 0ad3c4811d; its claim was deleted, not rewritten)
- [WARNING] android/README.md:175 and android/phone-test-checklist.md:7 — both stated an unchecked outcome ("always gets the Custom Tab", "opens with the address bar") --> FIXED (516b39e74b): both claims deleted; the checklist says what the app shows there has not been checked on a phone
- [NIT] workflow comment and README lines unevenly wrapped --> fixed in 516b39e74b
- [NIT] an upgraded phone keeps the launcher's last nonce forever --> recorded on #11310 (it was already true on main)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] OpenAddressActivity.java:42 — no follow-up card for the full-screen path --> FIXED: filed #11310; the plan names it (3f5f8dcd40, 2f69ea8d2c)
- [WARNING] android/README.md:330 — "Opening your own Kosmos" still reads as live --> FIXED (3f5f8dcd40): a note at the section's top says it was written for the TWA app and points at #11310
- [NIT] plan said the FileProvider and splash were kept while the diff trimmed twa_splash --> fixed in 3f5f8dcd40 (plan now lists the twa_splash and FRAGMENT_KEY removals)
- [NIT] evidence script has no "no longer runs" note; history sections lack per-section labels --> DEFERRED: evidence folders are records and stay unedited

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
**Converged** — no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | android/phone-test-checklist.md:219 | BRANCH | cold-paint script names removed activity | FIXED | b39cbb29f5 |
| 2 | 1 | WARNING | android/phone-test-checklist.md:229 | BRANCH | points at a deleted README command | FIXED | b39cbb29f5, 5512f6de24 |
| 3 | 1 | WARNING | android/README.md:368 | BRANCH | full-screen bullet contradicts new text | FIXED | b39cbb29f5 |
| 4 | 1 | WARNING | android/README.md:347 | BRANCH | present-tense launcher nonce paragraph | FIXED | b39cbb29f5 |
| 5 | 2 | WARNING | android/phone-test-checklist.md:68 | BRANCH | checklist expects full-screen open | FIXED | 0ad3c4811d |
| 6 | 2 | WARNING | android/README.md:131 | BRANCH | history sections only partly marked | DEFERRED | already marked removed; history out of scope |
| 7 | 3 | WARNING | android/README.md:175 | BRANCH | unchecked outcome stated as fact | FIXED | 516b39e74b (claim deleted) |
| 8 | 3 | WARNING | android/phone-test-checklist.md:7 | SELF | unchecked outcome stated as fact | FIXED | 516b39e74b (claim deleted) |
| 9 | 3 | CONVENTION-shaped NIT | .github/workflows/android.yml:164 | BRANCH | uneven wrap after edit | FIXED | 516b39e74b |
| 10 | 4 | WARNING | OpenAddressActivity.java:42 | BRANCH | no follow-up card for the dead full-screen path | FIXED | #11310 filed; 2f69ea8d2c |
| 11 | 4 | WARNING | android/README.md:330 | BRANCH | Opening your own Kosmos reads as live | FIXED | 3f5f8dcd40 |
| 12 | 4 | NIT | android/evidence/cct-warmup-4109 | BRANCH | evidence script has no stale note | DEFERRED | evidence is a record |

### Outstanding questions (ASKED, still unresolved when the run ended)
None.

### NITs (non-blocking, across all iterations)
- README Browser warmup second paragraph is still present tense (iteration 5)
- checklist console step no longer names the line to look for (iteration 5)
- an upgraded phone keeps the launcher's last nonce forever; already true on main, on #11310 (iterations 3, 5)
- workflow comment wrap still uneven (iteration 5)

### Strengths (across all iterations)
- A whole-repo search finds no live code, manifest, resource, test or CI reference to anything removed (every round)
- OpenAddressActivity keeps the same prefs file and key, so its behaviour is unchanged; it cannot collide with PushTapProof's own prefs (iterations 1, 3, 5)
- Resources that look like leftovers but are still used were kept: loadError title, message and retry; launchUrl; providerAuthority; the splash drawable and colour; the dark bar colours (iterations 1, 3, 5)
- The CI suite list drops exactly the two deleted suites, so its "every named suite ran" guard stays meaningful (iterations 2, 3, 4)
- The plan states finished, the decision and its rejection, and its weakest premise (no device run) (every round)
