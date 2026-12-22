---
pre_challenge: true
method: challenge-loop
branch: archivesdk-11677
diff_hash: b297fba970bc6c796b9b26a07ed0e8accea49c389edb06ebe55149d97f0aabad
validation: passed
subdir_audit: passed
timestamp: 2026-12-22T04:44:46Z
iterations: 7
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 7
**Converged:** Yes
**Total findings:** 23 (1 BLOCKER, 12 WARNINGs, 0 CONVENTIONs, 10 NITs counted once each)
**Fixed:** 13 | **Deferred:** 2 | **Asked (awaiting user):** 0

Validation (queued-heavy, the repo's pre-PR sequence): run 1 red (the new test did not require tmpscope first,
test-support.tmpscope-first-9104), fixed; runs 2 to 7 green (557 pass, 0 fail on the last). test-archive-config.sh
(run by iOS CI) VERDICT: PASS on the final head; node tests 13 of 13.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/tools/archive.sh:210 — the compile-here route had no SDK check, so a 27.0-SDK build could still reach TestFlight --> FIXED (archive.sh checks the archive it signs before the export, on both routes)
- [WARNING] .claude/plans/archivesdk-11677.md:23 — the weakest premise (27.0 exports a 27.2 archive) unmeasured, README silent --> FIXED (README says what to do if the export refuses)
- [NIT] ios/README.md:192 — new paragraph split a colon from its list --> FIXED (moved)
- [NIT] .github/workflows/ios-archive.yml:62 — same annotation for too-old and unreadable --> FIXED (split by exit code)
- [NIT] ios/tools/archive-sdk-ok.sh:19 — a 64-bit-overflowing major reads as too old; fails closed

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/tools/archive.sh:218 — compile-here refusal came only after the compile and after App Store Connect --> FIXED (early check of the selected Xcode's SDK before both)
- [WARNING] ios/README.md — did not say the refusal came after the compile --> FIXED (README rewritten to the new order)
- [NIT] archive-sdk-ok.sh huge component, extra components untested, text-position tests brittle

#### Iteration 3
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [BLOCKER] ios/tools/archive.sh:226 — broke ios/tools/test-archive-config.sh (CI): its stand-in xcodebuild and fake archives name no SDK, so six cases were refused (confirmed: the old test against the new archive.sh failed 6 cases on this computer) --> FIXED (stand-ins name an SDK, a stand-in xcrun reports this computer's SDK, three new cases each show a refusal firing; they go red with the checks removed)
- [WARNING] ios/tools/archive.sh:211 — a taken archive was checked only after App Store Connect --> FIXED (checked as soon as it is unpacked)
- [NIT] workflow plutil failure skipped the unreadable message --> FIXED (|| sdk="")
- [NIT] leading zeros pass

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] .github/workflows/ios-archive.yml:46 — Xcode 27.2's SDK on the image unproven --> FIXED (plan records the measurement: ios-duo run 50955702350 built with it on xcode-27 and read iphonesimulator27.2)
- [WARNING] ios/tools/archive.sh:216 — an xcrun failure printed "builds against 'iphoneos'" --> FIXED (says it names no SDK; my first version doubled the version, caught by checking the message, test now pins the exact text)
- [WARNING] ios/tools/test-archive-config.sh:149 — key cases no longer reached the export (SELF) --> FIXED in iteration 5 (see there)
- [NIT] text tests brittle; build-history claim; beta suffix returns 2

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
**Self-generated:** 1 of the above
- [WARNING] ios/tools/test-archive-config.sh:145 — my iteration-4 fix's comment claimed the key runs reach the export; the stand-in shifted its arguments away first, so it wrote no archive (SELF, prose and code) --> FIXED (arguments saved before the loop; checked directly that it writes the archive and still records the key; the claim is now true and shown)
- [NIT] no empty-xcrun case --> FIXED (case added)
- [NIT] a PASS line overstated --> FIXED
- [NIT] header did not list the SDK refusals --> FIXED
- [NIT] overflow label; plan's first post-merge check

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/README.md:206 — recovery said install 27.1; the export may need the archiving version --> FIXED (install 27.2, the workflow's)
- [WARNING] ios/tools/archive.sh:219 — the only route while this computer has 27.0 rests on the unmeasured export --> DEFERRED: intended (the point of the change); the plan now names the first post-merge check, one --from-archive export of a real tar without --upload, result on the card
- [NIT] unbacked "builds 89 to 93" claim --> FIXED (removed from the README and the workflow comment)
- [NIT] text tests brittle; stand-in stitching hard to read

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Converged** — no new actionable findings.
- [NIT] .claude/plans/archivesdk-11677.md:6 — Change list omits the archive.sh refusals and the test-archive-config cases
- [NIT] .github/workflows/ios-archive.yml:24 — comment omits the image's 27.3 RC
- [NIT] ios.archive-sdk-11677.test.js:41 — compile-block anchor brittle (fails safe)

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | ios/tools/archive.sh:210 | BRANCH | compile-here route unchecked | FIXED | 9e5867edbc |
| 2 | 1 | WARNING | .claude/plans/archivesdk-11677.md:23 | BRANCH | export premise, README silent | FIXED | 9e5867edbc |
| 3 | 2 | WARNING | ios/tools/archive.sh:218 | BRANCH | refusal after compile and ASC | FIXED | f3cef7d5de |
| 4 | 2 | WARNING | ios/README.md | BRANCH | README order wrong | FIXED | f3cef7d5de |
| 5 | 3 | BLOCKER | ios/tools/archive.sh:226 | BRANCH | broke test-archive-config.sh in CI | FIXED | 9468376c2d |
| 6 | 3 | WARNING | ios/tools/archive.sh:211 | BRANCH | taken archive checked after ASC | FIXED | 9468376c2d |
| 7 | 4 | WARNING | .github/workflows/ios-archive.yml:46 | BRANCH | 27.2 SDK unproven | FIXED | f337d11df2 |
| 8 | 4 | WARNING | ios/tools/archive.sh:216 | BRANCH | xcrun failure message | FIXED | f337d11df2 |
| 9 | 4 | WARNING | ios/tools/test-archive-config.sh:149 | SELF | key cases stop before export | FIXED | 4d74e3801f |
| 10 | 5 | WARNING | ios/tools/test-archive-config.sh:145 | SELF | comment claimed export reached | FIXED | 4d74e3801f |
| 11 | 6 | WARNING | ios/README.md:206 | BRANCH | recovery named 27.1 | FIXED | 2bcec716ab |
| 12 | 6 | WARNING | ios/tools/archive.sh:219 | BRANCH | only route rests on unmeasured export | DEFERRED | by design; first post-merge check in the plan |
| 13 | 1 | NIT | ios/tools/archive-sdk-ok.sh:19 | BRANCH | overflow labelled too old | DEFERRED | fails closed; no real DTSDKName is that long |

### Outstanding questions (ASKED, still unresolved when the run ended)
- none

### NITs (non-blocking, across all iterations)
- [NIT] archive-sdk-ok.sh: a component past 64 bits prints a bash error and exits 1, not 2 (iterations 1, 2, 5)
- [NIT] ios.archive-sdk-11677.test.js: source-text ordering pins are brittle to reformatting; they fail safe and the behavioural cases in test-archive-config.sh carry the real weight (iterations 2, 4, 6, 7)
- [NIT] archive-sdk-ok.sh: leading zeros and extra components accepted; harmless for real names (iterations 2, 3)
- [NIT] test-archive-config.sh: the kbin stand-in is stitched with head/tail/sed (iteration 6)
- [NIT] plan Change list omits archive.sh and test-archive-config.sh; workflow comment omits the 27.3 RC (iteration 7)

### Strengths (across all iterations)
- archive-sdk-ok.sh's three exit codes, numeric comparison, and fail-closed handling of empty and malformed names
- Checks in the right order on both routes: before the compile, after unpacking a taken archive, and before every export; all safe under set -euo pipefail
- New test-archive-config.sh cases assert wording only archive.sh prints and the recorded xcodebuild arguments, so none passes for another reason; the 27.2 defaults act as positive controls
- The plan names its weakest premise and the first post-merge check
