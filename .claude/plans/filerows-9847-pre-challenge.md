---
pre_challenge: true
method: challenge-loop
branch: filerows-9847
diff_hash: fac4c35c6b13318cf5b6a2587be63b69d60ab8591935a5b6c237940b93e7bf2c
validation: passed
subdir_audit: passed
timestamp: 2026-12-04T02:50:02Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4, reviewer models alternating (Opus rounds 1 and 3, Sonnet rounds 2 and 4), each blind and whole-branch, nothing pre-cleared.
**Converged:** Yes. Round 4 found 0 BLOCKER, 0 WARNING, 0 CONVENTION, 2 NIT.
**Total findings:** 26 (1 BLOCKER, 8 WARNINGs, 4 CONVENTIONs, 13 NITs)
**Fixed:** 18 | **Deferred:** 2 | **Kept as decided (reason recorded):** 6 | **Asked (awaiting user):** 0

### Validation
- The repo's own pre-PR selection (tools/pre-pr-tests.js) on b18b6281a5, the final code: 534 test files, 4336 tests,
  4335 pass, 0 fail, 0 cancelled, 1 skipped. Every shell guard it names exits 0.
- The nine file-row and preview test files: 0 fail. web.filerows-9847.test.js also passes under LC_ALL=ru_RU.UTF-8.
- Mutation checks, each red and then restored: the bare B, the all-number date in agentDirRow, the fingerprint back in
  the Files row line, the Documents hover removed, the preview line dropped, the 12-hex guard removed, the fingerprint
  repeated in the fallback card, .pv-fp missing from the tap list, the rail's data-fp removed.
- Control: on origin/main web.agent-files-3614.test.js passed 14 of 14 before the change.
- Merges cleanly with origin/main at the time of writing (19 commits ahead of the base).

#### Iteration 1 (Opus): 3 WARNING, 2 CONVENTION, 6 NIT
- [WARNING] Fixed. A phone has no hover, so the fingerprint was nowhere a phone could see: the file preview names it (made right in round 2).
- [WARNING] Fixed. The Documents row's hover was unpinned: a test, mutation-checked.
- [WARNING] Deferred in part. No rendered check of a row under 1 KB: the browser check's size pattern now accepts bytes; a rendered fixture is left to the design shots and CI's browser checks.
- [CONVENTION] Fixed. A stale comment above fileFingerprint.
- [CONVENTION] Deferred in part. fileDay repeats a form written inline elsewhere: the comment says so; one helper for all is a later tidy-up.
- [NIT] Fixed. A locale-dependent test assertion: the month is read from formatToParts.
- [NIT] Fixed. docsFingerprintFill's comment: says what it now fills.
- [NIT] Fixed. The spoken fingerprint kept on purpose: stated in the comment.
- [NIT] Kept as decided. "1023 bytes" is longer in the narrow panels: the card asked for it.
- [NIT] Fixed. A redundant Date conversion in agentFileRow.
- [NIT] Fixed. Harness stubs still write " B": each says it is a stand-in.

#### Iteration 2 (Sonnet): 1 BLOCKER, 2 WARNING, 1 CONVENTION, 3 NIT
- [BLOCKER] Fixed. The preview showed meta only on its fallback card, so a working preview showed no fingerprint: a .pv-fp line under the name in the bar, for every kind of preview.
- [WARNING] Kept as decided. A preview opened before the Documents fill lands shows none: stated as a known limit in the plan (the row showed none either).
- [WARNING] Fixed. The new preview path was pinned only by source: behaviour tests of filesPvOpen's fp field (good, missing, malformed) plus pvOpen pins.
- [CONVENTION] Fixed. A dense meta one-liner: fp is its own field.
- [NIT] Fixed. An assertion message read as the passing state.
- [NIT] Kept as decided. aria-description support is uneven: stated in the plan.
- [NIT] Kept as decided. fileDay duplicates an inline form: stated debt.

#### Iteration 3 (Opus): 3 WARNING, 1 CONVENTION, 2 NIT
- [WARNING] Fixed. A tap on the fingerprint closed the preview: .pv-fp is in the tap list, pinned.
- [WARNING] Kept as decided. A file the preview does not open shows no fingerprint on a phone: stated limit with reasons in the plan.
- [WARNING] Fixed in part. The rail's data-fp was unpinned: pinned. A behavioural pvOpen harness is not built (it needs about twenty collaborators); kept as source pins, the file's form.
- [CONVENTION] Fixed. The 6761 test header described the old contract.
- [NIT] Fixed. A test case that could not run (an empty size): removed.
- [NIT] Fixed. The line's negative margin when the name is hidden: a sibling rule.

#### Iteration 4 (Sonnet, whole branch): 2 NIT
- [NIT] Kept as decided. pvOpen pinned by source, not rendered: the file's existing form; the design shots show it.
- [NIT] Fixed. A source-only test now says where the painters' output is pinned.

### Final Ledger
| # | Round | Severity | Finding | Outcome |
|---|---|---|---|---|
| 1 | 2 | BLOCKER | Preview showed the fingerprint only on the fallback card | Fixed |
| 2 | 1 | WARNING | No rendered check of a row under 1 KB | Deferred (pattern fixed; shots, CI) |
| 3 | 1 | CONVENTION | fileDay duplicates an inline form | Deferred (stated) |
| 4 | 2 | WARNING | Preview before the fill shows none | Kept (stated limit) |
| 5 | 3 | WARNING | Unpreviewable files on a phone | Kept (stated limit) |
| 6 | 1 | NIT | bytes longer in narrow panels | Kept (card asked) |
| 7 | 2 | NIT | aria-description support | Kept (stated) |
| 8 | 2 | NIT | fileDay duplication | Kept (stated) |
| 9 | 4 | NIT | pvOpen source pins | Kept (file's form) |
| - | all | - | every other finding listed above | Fixed |

### Weakest premise (from the plan)
- That nobody compares fingerprints by eye in the list. What would change it: a person or agent asking for it back in the row.
