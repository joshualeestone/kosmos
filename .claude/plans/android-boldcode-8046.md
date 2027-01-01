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
- Each emphasis arm's body is one possessive group whose parts never overlap (review 3): the lazy
  repetition first used took a Java stack frame per part, so `** ` and 3,000 backticks, or 1,500 code
  spans, overflowed the stack where main's bold did not. The italic arms overflowed on main the same way
  (2,500 code spans), so they get the same shape. Measured on JDK 21: no overflow at 9,000 backticks or
  2,400 code spans, and the closed case still matches.
- `android.yml` gains the file in both `push` and `pull_request` paths.

Rejected: removing code spans before the inline pass (the board's order). It would rewrite the whole
spans pass for three arms.

Weakest part: no device or emulator run. The rule was compiled and run on ICU's own C regex engine
(macOS libicucore, ICU 78.1, through uregex_open), which is the engine Android's java.util.regex wraps:
it compiles, reads the named cases as the JVM does, and runs 9,000 backticks or 2,400 to 3,000 code
spans after each mark, open and closed, with no error. A phone's ICU is an older release with Android's
own settings, so that exact build is still unchecked. If the pattern failed to compile there, `object
Chat` would fail to load (the fallback in `spans` covers matching only), which is why the ICU run matters.

## Validation

- The extracted rule run on JDK 21 against the new test's cases, long unclosed lines and 9,000 backticks
  or 2,400 code spans after each mark; the old rule on main leaves the marks on screen for the three cases
  from the second read (control).
- `:app:testDebugUnitTest` (all Android unit tests), through the heavy queue after the 0.8.85 lift: 1,259
  of 1,259 after review 4. Re-run after each later review round.
- Review 5: the nested bold inside an italic now holds code too (`*a **b `c*d` e** f*`), the rule is
  built from named parts, and `spans` falls back to the text as typed if the engine throws.
- The assembled rule compiled and run on ICU 78.1's C engine (uregex) on this Mac: the named cases and
  every long-line case above, no error.
- Reviews 6 to 8 and a fresh blind read: fuzzing against the board's own pjRichSpans found no input that
  main drew like the board and this branch does not.
- Not run: a device or emulator, so a phone's own ICU build (see Weakest part).
