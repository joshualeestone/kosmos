# android-boldcode-8046: bold, __ and strike hold code that holds their mark

Task 61 of Kosmos Inside Out. From Sonya Blade's second read of #10580 on #8046 (comment 8269180681).

## What was wrong

1. `**Run `rm *.tmp` first**`, `__use `my_var` now__` and `~~old `a~b`~~` left their marks on screen on
   Android: the bold, `__` and strike arms of `Chat.inline` stopped at the first mark, even inside code.
   The italic arms already take a code span whole.
2. `android.yml` did not start on `test-support/mdtable-cases.json`, which `ChatMarkdownTest` reads.

## Decided

- The three arms take a code span whole, as the italic arms do. A backtick that opens no code span (no
  text and then a backtick after it, which covers an empty pair) is plain text, as the board reads it, so
  `**it`s**` and `**it``s**` stay bold (review 1: an empty pair first read as code and lost the bold). The
  italic arms get the same plain-backtick alternative (review 2): the board draws `*it`s*` italic, and on
  main Android showed its marks. A backtick with a partner opens
  code, so `**a `b** c`` keeps its code and no bold, as the board takes code out first.
- Plain runs are possessive in all three (Sonya's note), so a long unclosed `**` line stays linear.
- `android.yml` gains the file in both `push` and `pull_request` paths.

Rejected: removing code spans before the inline pass (the board's order). It would rewrite the whole
spans pass for three arms.

Weakest part: checked on the JVM regex engine only (no device run; review 2 asked for one and it is
deferred, because every construct used, possessive runs, lookahead and lookbehind, already ships in the
italic arms of Android 0.2.1) (a Java run of the extracted rule, then the JVM unit
tests); Android's ICU engine is not run until the app is. Possessive quantifiers and lookahead are
both ICU features, and no `(?U)`-style flag is used.

## Validation

Before the Gradle run: the extracted rule run on JDK 21 against the cases in the new test and a 10,000-character
unclosed line (3 ms); the old rule on main gives the marks-on-screen result for the first three
(control). Then `:app:testDebugUnitTest --tests io.kosmos.app.ChatMarkdownTest` after the 0.8.85 lift.
