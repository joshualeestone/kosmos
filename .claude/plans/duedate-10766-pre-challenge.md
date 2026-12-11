---
pre_challenge: true
method: challenge-loop
branch: duedate-10766
diff_hash: 7ff7d42670b4843457fa19d5d9f3180ca80cafd44b688bd74bc969d728ba0838
validation: passed
subdir_audit: passed
timestamp: 2026-12-11T14:28:02Z
iterations: 3
converged: true
---

# Challenge loop proof: duedate-10766
diff_base: f23211e97f565a401bd35ca7e765796cf83614c0
reviewed_head: e89f849e7a2022e9ea3cda6385127ff0343c854b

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

After the pull request's first CI run: the hold field's name in the page's source is the iPhone's word for word again (the page adds "no date yet" when it draws it), and the check no longer judges paint and width on Linux's WebKit, which draws no date field.

## Mutations, each put back
- the field's own text painted again: 8 red, both engines, both themes
- the letter colour back to --k-bg: 2 red, dark only
- no dtEmptyPaint on repaint: 4 red
- the box's colour rule removed: 4 red

## Runs
- docs/browser-checks/render-empty-date-10766.js: 68 passed on a Mac, Chromium and WebKit, light and dark.
- The eight other page checks this change touches (named in this commit), run on the final head: passed.
- After the rebase onto 0.8.58 (one clash, two rows added to the same table, both kept): this check again, the 664 test files that read the page (8279 pass, 0 fail) and the 144 root guard files (1928 pass, 0 fail). The eight other page checks were not run again here; CI runs them.
- tools/pre-pr.sh, a chosen part of the suite, not the whole of it: see the pull request.
