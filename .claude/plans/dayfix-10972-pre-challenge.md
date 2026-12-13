---
pre_challenge: true
method: challenge-loop
branch: dayfix-10972
diff_hash: f72a6066271ae5f97f06c2e5edd31dd990fb84b35eeb43be1e2e60f6a444fa27
validation: passed
subdir_audit: passed
timestamp: 2026-12-13T11:52:58Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** Yes, on the 8-round rule. Round 4 (whole branch) found no BLOCKER or WARNING; rounds 5 to 8 followed the design-shot screen, Mona Lisa's design review (the clash line above the button) and the findings after it. Round 8 (whole branch, Sonnet, after round 7 on Opus) found no BLOCKER; its WARNING and NITs are deferred to task 63 of Fleet Builders.
**Total findings:** 1 BLOCKER, 10 WARNINGs and 30 NITs across rounds 1 to 8
**Fixed:** the BLOCKER, 9 of 10 WARNINGs and 17 NITs; round 8's WARNING deferred (task 63) | **Kept, with reasons:** the rest (below)

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 2 WARNINGs, 6 NITs
- [BLOCKER] PowerShell ends a single-quoted string at U+2018 to U+201B, so a title holding one ran a command from the printed line in pwsh (measured) --> FIXED: those titles get the title-and-shape form.
- [WARNING] a fix worked out from older words could overwrite a newer title --> FIXED: expect_sentence, refused with 409 inside setText's write; browser arm F6 fails without it (mutant run).
- [WARNING] control characters came out changed or raw --> FIXED: no fix offered for a title holding one.
- NITs: focus after the fix, the unsaved-rule case, double press, task show's whitespace --> FIXED. A CLI backslash case --> ADDED. The per-request closure in server.js --> KEPT (negligible).

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 4 NITs
- [WARNING] Windows PowerShell 5.1 drops or doubles a " or \ handing an argument to a program --> FIXED: those titles get the title-and-shape form.
- NITs: separators and lone surrogates --> FIXED (no fix offered); task show's prefix strip --> FIXED (titleFixBody); a leading dash --> FIXED (the shape form); the masked-sentence worry --> KEPT (the list sends the stored sentence).

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 3 NITs
- [WARNING] an agent was offered an edit setText refuses for the person's words --> FIXED: the line says to ask the person (personWordsOf mirrors the refusal); an agent-made task keeps the command (control).
- [WARNING] the shape in double quotes would expand a $ --> FIXED: "quoted for your shell".
- NITs: the leading-dash comment --> FIXED; the edit form and the button --> FIXED (hidden while the form is open, F8); task show's project id --> FIXED (scrubbed).

#### Iteration 4 (whole branch)
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 4 NITs
- Mixed-case day names come out lower case --> KEPT: harmless and rare.
- ! history expansion in an interactive shell --> KEPT: the line is read by agents, whose shells are not interactive.
- "ask the person" also shown to the person at their own terminal --> KEPT: still true, and the page button does it.
- A cmd.exe shim on Windows --> CHECKED, none: kosmos.ps1 hands the arguments to node through an argv file.

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 2 NITs (the new design-shot screen)
- Its verify did not check the row was shown --> FIXED. One closed task per size, as its neighbour does --> KEPT.

#### Design review (Mona Lisa, m14592, then passed m14601 at a01d7c6de2)
- The button sat under the next-run sentence, not under the problem it fixes --> FIXED: the clash sentence on its own line directly above the button; with no fix it stays in the repeat line.

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 3 NITs
- [WARNING] nothing tested that the Tasks list row keeps the clash --> FIXED: web.task-runpost-10696 (a mutant on the list row fails it). NITs: the header comment, aria-describedby, a dead "&& said" --> FIXED.

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 7 NITs
- [WARNING] a half-made rule change brought the button back --> FIXED (any unsaved change hides it; F7 clears the time).
- [WARNING] the no-sideways-scroll check ran where the button was not shown --> FIXED (F5 with the button; F9 a long unbroken title, a mutant without the wrap fails it). The task page's own heading overflows on main too: #10981.
- [WARNING] & | < > ^ % in cmd.exe --> FIXED (the type-it form).
- NITs: the CLI fixture, the server test comment, task show's person text, the screen comment, the README row --> FIXED. Set phrases ("Cyber Monday") --> KEPT: the person sees the exact title before pressing. The rule's day in the stale guard --> DEFERRED (task 63).

#### Iteration 8 (whole branch)
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 4 NITs
- [WARNING] the single-quoted line is not for cmd.exe, where a plain multi-word title splits (not a security issue: the special characters take the safe form) --> DEFERRED (8-round rule): task 63.
- NITs (the rule's day in the stale guard, the person form's lead words, SENTENCE_MAX read by regex, two CSS comments on one line) --> DEFERRED: task 63.

#### Final whole-branch read (after round 8, as the rule asks for the last read; covers e404942c95)
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 4 NITs
- Commit after round 8: the browser check now uses pastFirstRun (tools.browser-checks-firstrun-9519 refused the old one-look pattern; pre-pr caught it).
- [WARNING] the rule can change between the page's poll and the press (the guard covers only the title) --> DEFERRED: task 63, and on the card.
- [WARNING] cmd.exe: a one-word title keeps its quote marks, a multi-word one is a usage error --> DEFERRED: task 63, and on the card.
- NITs (task show's person text for the person, offering the rule's own fix, CLI edit staleness, a CSS comment on the wrong line) --> DEFERRED: task 63.

#### Rebase onto main (kosmos#10944 merged holdsNoWorkNow into engine/taskrepeat.js)
- The one conflict was the module.exports line: both names lists kept. After it, 23 test files that touch taskrepeat
  (the branch's own and #10944's): 382 pass, 0 fail.

#### Whole-branch read after the rebase (covers 63ed65b2bf's code)
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 1 NIT
- The project id is printed unquoted in the run line; ids are slugs today --> DEFERRED: task 63.

#### Second rebase, onto 7dc92afd44 (kosmos#10981 merged: .pjtitle h2 wraps a long title)
- One conflict, docs/browser-checks/README.md (#10981's row beside this branch's): both kept; the README diff against
  main is this branch's one row. Tests touching the change (57) and every web.* test (4428) pass; render-dayfix-10972
  and render-titlewrap-10981 both pass on the combined page.
- Read of the resolution (opus, whole branch): 0 BLOCKERs, 2 WARNINGs, 2 NITs.
  - [WARNING] a webhook's title (outside text, marked everywhere else) was printed bare as a ready-to-run line -->
    FIXED: outsideWordsOf; the repeat answer and task show offer no fix for it, the clash is still said, the person's
    button stays. Engine and server tests with webhook arms; both fail with the rule off (mutant run).
  - [WARNING] F9's comment was stale once main wrapped the heading, and F9 skipped the page's scroll width --> FIXED:
    F9 asserts no sideways scroll; without the button's wrap rule it fails at both sizes (mutant run).
  - NITs: an unused measurement in F9 --> removed. Main's own titlewrap README row --> #10981's follow-up.
- Read after those fixes (sonnet, whole branch): 0 BLOCKERs, 0 WARNINGs, 2 NITs (the JSON rows still carry the fix
  for a webhook task, read by no printer; a person-reworded webhook title gets no fix line) --> DEFERRED: task 63.

### Validation
- pre-pr: rc 0 at e404942c95 (722 test files and the gates). After it: engine/dayfix-10972.test.js 7/7; server.task-repeat-4787 and cli.task-reviewer-4787 pass; the 17 test files naming setText or the text route pass (271); every web.* test passes (4413).
- Browser check render-dayfix-10972 (F1 to F8, light 1400 and dark 390) passes and fails against main's page; each surface-matched check ran on this branch (see the commit trailers).

#### Third rebase, onto 2e29b52f63 (kosmos#10960 and #10989 merged)
- The pool parked 3e0cde9702: it no longer rebased on main. The only conflicts were in docs/browser-checks/README.md, where
  main's corrected render-titlewrap-10981 row (#10989) sat under this branch's render-dayfix-10972 row. The resolution
  keeps the branch's dayfix row and main's titlewrap row.
- Measured: the README diff against main adds only the dayfix row; outside it and the plans, the branch's changed lines
  are identical before and after (682 lines, -U0, index and hunk lines dropped).
- Blind read of the resolution (sonnet): 0 BLOCKER, 0 WARNING, 0 NIT. The seven files both sides touched have no
  overlapping hunks or shared identifiers. dayfix-10972 7/7, task-repeat-4787 22/22, donewhen-replaced-10957 6/6,
  task-runpost-10696 5/5, cli.task-reviewer-4787 7/7; every tools.windows-kosmos-cli test file passed (parity 12/12).

#### Fourth rebase, onto c5793f3709 (#10992 and #10592 merged)
- The same README row conflict: #10992 changed the render-titlewrap-10981 row under this branch's render-dayfix-10972
  row. Resolved the same way (the branch's dayfix row, main's titlewrap row), by the same checked resolver.
- Measured: the README diff against main adds only the dayfix row; outside it and the plans, the branch's changed lines
  are byte-identical to the pre-rebase head's (614 lines, -U0).
