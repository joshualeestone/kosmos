---
pre_challenge: true
method: challenge-loop
branch: duedate-10766
diff_hash: e5eacf44bcb7f5efd6cd6b6668a47ea6ca0ef54401eb332742633810d151fb35
validation: passed
subdir_audit: passed
timestamp: 2026-12-11T10:14:25Z
iterations: 3
converged: true
---

# Challenge loop proof: duedate-10766
diff_base: 16295a7906438d5289d6b4ae36da4c1805996b1f
reviewed_head: 712b6a41cfdf9cc9d4953b1a2d60a1bfafc6e9a0

Three blind rounds (Sonnet 5.5, Opus 5.5, Sonnet 5.5), each a fresh agent reading the whole branch. No round found a blocker.

#### Iteration 1
- [WARNING] A set due date turned grey: the new box took the row's quiet label colour. FIXED (.tmeta > .dt-box), and the check compares the field's colour with its row's.
- [NIT] A hidden hold field left an empty box and a gap. FIXED (display none), asserted.
- [NIT] On Linux's WebKit the control is skipped. KEPT: it may draw an empty date as a blank text box; Chromium covers the rule there and the comment says so.

#### Iteration 2
- [WARNING] A half-typed date read "No date". FIXED: it reads "Not finished" (validity.badInput), and the name says the same.
- [WARNING] In Chromium at 320 and 390 px the hold's field ran past its card. FIXED (the input shrinks with its box), asserted at 320 px.
- [NIT] The words are 13px and the focused field 16px on a phone. KEPT: the size only shows while typing.
- [NIT] A name starting with a sharp s gives two letters, clipped at 200 percent root text. KEPT: the shared initials() does this on every disc.

#### Iteration 3
- [WARNING] The five-second repaint wiped a half-typed due date. FIXED: it stays on its own task and goes when another task opens; asserted through a repaint.
- [WARNING] youInitial sat between youFaceHtml and its comment. FIXED (moved below).
- [NIT] A comment named the disc's old letter colour. FIXED.
- [NIT] The check saved a date twice. FIXED.

The fixes of iteration 3 were not read by a fourth reviewer; the check and the mutations below cover them.

## Mutations, each put back
- the field's own text painted again: 8 red, both engines, both themes
- the letter colour back to --k-bg: 2 red, dark only
- no dtEmptyPaint on repaint: 4 red
- the box's colour rule removed: 4 red

## Runs
- docs/browser-checks/render-empty-date-10766.js: 68 passed, Chromium and WebKit, light and dark.
- The eight other page checks this change touches (named in this commit), run on the final head: passed.
- tools/pre-pr.sh, a chosen part of the suite, not the whole of it: see the pull request.
