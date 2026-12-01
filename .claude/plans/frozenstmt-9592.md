# frozenstmt-9592: check-frozen-roots stops a declaration at its statement's end

Card: kosmos#9592 (Splinter assigned it to me, 06:24 CST 12-01).

## Finished looks like
- `tools/check-frozen-roots.js`: a declaration whose FIRST line is one whole statement followed by a trailing comment ends at its `;`, and the comment is not part of the initializer (`firstLineEnd`). That is the card's shape: `const FOLDER_MEMO = { at: null, ... };   // kosmos#8417: ...` ran on into `function folderRows() {` and was flagged "via a resolver helper".
- Every other declaration uses the old rule unchanged (`initToLineEndSemicolon`, main's loop moved into a function).
- `tools/test-frozen-roots.sh` arms cover the card's shape, the control (a frozen const with a trailing comment is still flagged), and every shape the review rounds found. The banner prints the pass count.
- Both `FOLDER_MEMO` entries leave `KNOWN`. They live on #9564's branch, so that commit comes after #9564 merges, and the PR follows #9564 in Baron's order.

## Decided (at review round 5)
- Change the old rule in ONE place: the first line, and only when all of these hold:
  - no backtick sits outside a string before the comment (round 7: a template literal's `${ }` can hold quotes and backticks, which the scanner does not read);
  - a `//` or `/*` starts outside quotes, and no other `/` comes before it (round 6: a regex can hold a quote, a bracket or a `;`, so a first line with one is left to the old rule);
  - a `/*` either never closes on the line or only whitespace follows its close;
  - the code before it ends in `;`;
  - that code's brackets balance.
- Anything else, and every continuation line, uses the old rule.
- Rejected after rounds 1 to 5: a reader that tracks bracket depth across lines and ends at any trailing-comment `;`. Each round found a new way it ended early and hid a root that main catches:
  - a string holding `; //`;
  - an IIFE's inner `; // note`;
  - a regex ending in `\//`;
  - a regex holding a quote;
  - stray closers in a comment or regex.
  A line-based reader cannot know enough to do that safely, and the card only needs the first-line case. Catching an eager IIFE that main misses would be its own card.

## Weakest premise
The first-line reader models only ' and " strings with backslash escapes, brackets, and a trailing `//` or `/*` comment. A line with a backtick, or with any other `/`, goes to the old rule. A shape that it misreads and still answers on would end a declaration early. Seven review rounds built such shapes; the last three each found one, and each is now refused and pinned by an arm. No first line in engine/ is affected.

## Measured
- test-frozen-roots.sh all pass. Mutants:
  - the old `;`-at-line-end rule fails 2 arms;
  - not cutting the comment fails 1 arm.
- `node tools/check-frozen-roots.js engine`: rc 0.
- On #9564's engine/win32job.js, main's checker flags FOLDER_MEMO (rc 1) and this branch's does not (rc 0).

## Review round 1 (SUPERSEDED by round 5: the multi-line rightmost-`;` reader described here was replaced)
- Fixed: the rightmost rule and block comments opened after the `;`, each with an arm. Four mutants red:
  - old line-end rule: 3 arms
  - leftmost: 1
  - block comment required to close on the line: 1
  - comment not cut: 1
- Noted: main's KNOWN is already empty. The two FOLDER_MEMO entries exist only on #9564's branch, so they come out after it merges.
- Banner: the arm count is no longer printed.

## Review round 2 (SUPERSEDED by round 5: the multi-line reader described here was replaced)
- Fixed: a declaration ends only where the brackets its initializer opened have closed (`bracketDelta`, which skips quoted strings and a `//` comment). So the inner `; // note` of an eager IIFE no longer ends it. That also catches the plain IIFE, which main missed.
- Fixed: a `/*` comment counts as trailing only when nothing but whitespace follows its close.
- Comment wording now names template literals in the residual.
- Measured over all 1568 .js files under engine/ plus server.js, main's checker against this branch's:
  - no finding appears only on this branch;
  - 16 appear only on main, all trailing-comment false positives in test files (NO_POSIX_MODES and similar);
  - `node tools/check-frozen-roots.js engine` stays rc 0.
- Three more arms and three more mutants, each red: no depth gate, strings not skipped, loose block comment.
- Residual, now stated: a string or template literal that spans lines, a block comment, or a regex literal holding an unbalanced bracket miscounts the depth.

## Review round 3 (SUPERSEDED by round 5: the multi-line reader described here was replaced)
- A quote still open at a line's end makes the bracket count untrustworthy. That covers a regex literal such as `/['"]/`, an apostrophe in a block comment, and a template literal that continues onto the next line. In those cases `st.broken` is set and the old rule (`initToLineEndSemicolon`) decides that declaration. It does so too when no end is found within the cap. Review 3 measured 47 real declarations that had run to the cap under round 2's code.
- Template-literal state is not carried across lines. The broken flag sends that case to the old rule, which is what lets one arm guard it.
- The guard on `broken` lives in one place, the final check, and that check's mutant reds the template arm. The other copies were redundant and are removed.
- Arms added: regex quote, apostrophe in a block comment, multi-line template, bracket in a trailing comment. Mutants red: no broken flag, final check ignores broken, line comment not skipped.
- Mutating the backslash-escape skip is safe by design: a mis-read escape leaves a quote open, which falls back to the old rule.
- Re-measured over all 1568 engine/ files plus server.js: nothing is flagged only on this branch; 16 are flagged only on main (trailing-comment false positives); `engine` stays rc 0.

## Review round 4 (SUPERSEDED by round 5: the multi-line reader described here was replaced)
- A `//` right after a backslash, the end of a regex such as `/^a:\/\//`, marks the count untrustworthy, so that declaration falls back to the old rule. Before, it was read as a comment and could hide an IIFE's root that main catches.
- Arm added: the first line's own `; // note`, inside open brackets, is not the end. That covers the first-line depth gate, which had no arm. Both mutants red.
- Comments state the rule without review-round labels. Brackets inside a block comment are counted, which leads to a fallback; the comment now says so.
- Re-measured over 1568 engine/ files plus server.js: nothing is flagged only on this branch; 16 are flagged only on main; `engine` stays rc 0.

## Review round 5: design simplified
- Replaced the multi-line reader with `firstLineEnd`. All arms still pass (31).
- Seven mutants:
  - new rule off: 4 arms red
  - quotes not skipped: 3
  - unbalanced brackets allowed: 1
  - negative depth allowed: 1 (stray-closer arm)
  - code after a closed block comment: 1
  - comment not cut: 1
  - the escaped-slash check could never fire (the code before `//` must end in `;`), so it is removed.
- Over 1568 engine/ files plus server.js: nothing is flagged only on this branch; 16 are flagged only on main; `engine` rc 0; #9564's win32job.js rc 0.

## Review round 6
- A first line holding a `/` that does not start a comment (a regex, or division) is left to the old rule. Round 6 showed that a regex holding a quote flips the quote tracking, and one holding stray closers balances a real opener. Arm added (two shapes).
- The negative-depth check became unreachable on valid code once regexes are refused (strings and comments are skipped, so a closer can only be real). Its mutant passed, so it is removed.
- Six mutants, each red:
  - new rule off: 4 arms
  - quotes not skipped: 3
  - unbalanced brackets allowed: 1
  - code after a closed block comment: 1
  - comment not cut: 1
  - regex not refused: 2
- Re-measured: nothing is flagged only on this branch; 16 are flagged only on main; `engine` rc 0; #9564's win32job.js rc 0.

## Review round 7
- A first line with a backtick is left to the old rule. A backtick inside a template's `${ }` closed the scanner's quote early, and a root main catches was lost. Arm added (two shapes); its mutant (backtick read as a quote again) is red.
- The banner counts checks, not arms. The comment no longer claims a guarantee; the plan's weakest premise names what the reader does and does not model.
- Re-measured: nothing is flagged only on this branch; 16 are flagged only on main; `engine` rc 0; #9564's win32job.js rc 0.

## Review round 8 (last, by the 8-round usage rule; no BLOCKER open)
- Fixed: the comment and plan said "the line has no backtick". The code refuses a backtick only outside a string, before the comment; a backtick inside a string or inside the trailing comment is safe. Reworded.
- Marked rounds 1 to 4 as superseded by round 5's design.
- Noted: four arms (regex quote, apostrophe in a block comment, ANSI string, bracket in a comment) also pass on main, which reads those single-line declarations as one statement. They guard the new scanner against a future widening, and their mutants are red.
- Round 8's reviewer could not build valid JavaScript where `firstLineEnd` answers and the statement does not end there.

## After #9564 merged (08:3x CST 12-01)
- Rebased onto main c5c945a72e (clean). Removed both FOLDER_MEMO entries from `KNOWN`, which is empty again.
- `node tools/check-frozen-roots.js engine`: rc 0, with no KNOWN line printed.
- CONTROL: with this branch's new rule turned off and `KNOWN` still empty, the same command flags `engine/win32job.js:1048 FOLDER_MEMO` and exits 1. So the removal is enforced by the fix, not by luck.
- Against main's current checker over 1574 engine/ files plus server.js: nothing is flagged only on this branch. 17 are flagged only on main: FOLDER_MEMO, plus the 16 test-file trailing-comment false positives.
