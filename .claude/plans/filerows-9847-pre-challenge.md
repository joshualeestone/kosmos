---
pre_challenge: true
method: challenge-loop
branch: filerows-9847
diff_hash: c3709fccacaa838414aa3895bef50eef2f6b2be1ded14dfea61932844dd62da7
validation: passed
subdir_audit: passed
timestamp: 2026-12-04T05:08:10Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8, reviewer models alternating (Opus rounds 1, 3, 5, 8; Sonnet rounds 2, 4, 6, 7), each blind and whole-branch, nothing pre-cleared. Rounds 5 and 6 reviewed the branch again after Mona Lisa's design review changed code past round 4's convergence. Rounds 7 and 8 reviewed it after CI found the iPhone app's parity suite red (the phone pins the board's size and row wording), which the PR's first push did not run.
**Converged:** No: round 8, the fleet's cap, found 2 WARNINGs, both fixed after it (a source pin, and two pre-existing phone differences listed in the plan) with no review round of their own.
**Total findings:** 39 (1 BLOCKER, 13 WARNINGs, 4 CONVENTIONs, 21 NITs)
**Fixed:** 26 | **Deferred:** 3 | **Kept as decided (reason recorded):** 10 | **Asked (awaiting user):** 0

### Validation
- After rounds 7 and 8: the pre-PR selection on cfb01b8af5, the final code: 547 files, 4481 tests, 4471 pass, 0 fail,
  10 skipped. The iPhone suites: files 142/142, main 3011/3011; ios.board-parity-7084.test.js 24/24. Mutation: the
  phone row's old date form turns the files suite red.
- After Mona's review: the pre-PR selection on f4e6a7fcef: 539 files, 4406 tests, 4405 pass, 0 fail, 1 skipped; every
  shell guard passes. The last commit after it (0fcdb1669f) changes only a shot screen and a header comment; the two test
  files that read engine/filehash.js pass on it (18 of 18). Design shots: 16, 0 overflow, 0 errors. Design PASS from Mona.
- Mutation checks for the review changes: the size-first order and a missing 12px rule each turn a test red.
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

#### Design review (Mona Lisa, 20:52), between rounds 4 and 5
- Both lists write the date first; the Files screen small line is 12px; a shot of the preview bar (screen files-preview-fp-9847). Another year's date already shows its year. PASS at 20:56, confirmed at 21:03 on the final shot.

#### Iteration 5 (Opus, whole branch): 1 WARNING, 2 NIT
- [WARNING] Fixed. The preview-bar shot opened a .png the seed cannot draw, so it only ever showed the fallback card with the name hidden: it opens a Markdown file, previewed as text with the name visible.
- [NIT] Kept as decided. pdf-pages-8637 (Sonya Blade's screen) may now show the fingerprint line depending on hash timing: not this branch's screen.
- [NIT] Fixed. engine/filehash.js's header said the fingerprint is shown beside a file.

#### Iteration 6 (Sonnet, final, whole branch): 1 NIT
- [NIT] Kept as decided. The dialog is not described by the fingerprint line (aria-describedby): the line is real text in the bar, and the spoken limit is stated in the plan.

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
| 10 | 5 | NIT | pdf-pages shot may show the line | Kept (not this branch's screen) |
| 11 | 6 | NIT | aria-describedby for the line | Kept (stated limit) |
| - | all | - | every other finding listed above | Fixed |

### Weakest premise (from the plan)
- That nobody compares fingerprints by eye in the list. What would change it: a person or agent asking for it back in the row.

#### Iteration 7 (Sonnet, whole branch, after the iOS parity red): 2 WARNING, 2 NIT
- [WARNING] The phone's Files row wrote the year every time where the board's fileDay leaves this year's out. Fixed: Board.fileDay mirrors it, used by the row.
- [WARNING] The date wording could not fail in the iOS checks (a stand-in date closure). Fixed: fileDay tested for this year and another, and the board's fileDay pinned by source.
- [NIT] filesMeta's comment said size, date. Fixed.
- [NIT] The "fingerprint is left off" comment implied a difference that no longer exists. Fixed.

#### Iteration 8 (Opus, final, whole branch): 2 WARNING, 3 NIT
- [WARNING] Nothing checked that the phone's row uses fileDay. Fixed: a source pin on FilesView.swift, mutation-checked.
- [WARNING] Two phone rows already differed from the board before this card (the narrow agent panel shows size only on the board; folder rows have a date on the board, none on the phone). Kept: out of this card's scope, listed in the plan's Not changed for their own card.
- [NIT] pjDocMeta's comment said size, date. Fixed.
- [NIT] The 12px comment named #9846 as if on main. Fixed.
- [NIT] The phone's calendar can write an era year where the board writes Gregorian. Deferred: rare and cosmetic; stated in the code's comment.

Update 12:05 CST: rebased onto main 5b46b6d707 for Baron's fresh-merge probe; one new per-check trailer for render-viewer-buttons-9855.js (#9855, merged after this went green): the only #pv-x line adds .pv-fp beside it. Surface gate run locally: rc 0.
