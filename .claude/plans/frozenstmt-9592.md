# frozenstmt-9592: check-frozen-roots stops a declaration at its statement's end

Card: kosmos#9592 (Splinter assigned it to me, 06:24 CST 12-01).

## Finished looks like
- `tools/check-frozen-roots.js` `declarations()` ends an initializer at the `;` that closes the statement, even when a trailing `//` or `/* */` comment follows it, and drops that comment from the captured initializer. Before, the stop test was `;` at the very end of the line, so `const FOLDER_MEMO = { ... };   // kosmos#8417: ...` ran on into `function folderRows() {` and was flagged "via a resolver helper".
- `tools/test-frozen-roots.sh` arms (run by `yarn test:shell`):
  - the FOLDER_MEMO shape is not flagged;
  - CONTROL: a const whose own initializer calls the resolver, with the same trailing comment, still is;
  - a root named only in a trailing comment is not flagged;
  - a `;` inside a string with code after it does not end the statement.
- Both `FOLDER_MEMO` entries leave `KNOWN`. They live on #9564's branch, so that commit comes after #9564 merges. The PR follows #9564 in Baron's order.

## Decided
- The RIGHTMOST `;` whose rest of the line is only whitespace, a `//` comment or a `/*` comment (closed on that line or not), read per line: still linear (arm 6), no tokenizer. Review 1 found that the leftmost version stopped at a string's `;` in `'x; //' + os.homedir();` and missed the root, a false negative that main did not have.
- Rejected: stopping at the first `;` anywhere on the line. It would end `'a;b' + os.homedir()` early and hide the root (a false negative, the direction this gate must not err in).

## Weakest premise
A line with no real terminator whose last `;` sits in a string followed by `//` text (`'a; // b' + f()` continued on the next line) reads as an end. That is contrived and absent from engine/, and the brace counter below it has the same residual.

## Measured
- test-frozen-roots.sh all pass. Mutants:
  - the old `;`-at-line-end rule fails 2 arms;
  - not cutting the comment fails 1 arm.
- `node tools/check-frozen-roots.js engine`: rc 0.
- On #9564's engine/win32job.js, main's checker flags FOLDER_MEMO (rc 1) and this branch's does not (rc 0).

## Review round 1
- Fixed: the rightmost rule and block comments opened after the `;`, each with an arm. Four mutants red:
  - old line-end rule: 3 arms
  - leftmost: 1
  - block comment required to close on the line: 1
  - comment not cut: 1
- Noted: main's KNOWN is already empty. The two FOLDER_MEMO entries exist only on #9564's branch, so they come out after it merges.
- Banner: the arm count is no longer printed.

## Review round 2
- Fixed: a declaration ends only where the brackets its initializer opened have closed (`bracketDelta`, which skips quoted strings and a `//` comment). So the inner `; // note` of an eager IIFE no longer ends it. That also catches the plain IIFE, which main missed.
- Fixed: a `/*` comment counts as trailing only when nothing but whitespace follows its close.
- Comment wording now names template literals in the residual.
- Measured over all 1568 .js files under engine/ plus server.js, main's checker against this branch's:
  - no finding appears only on this branch;
  - 16 appear only on main, all trailing-comment false positives in test files (NO_POSIX_MODES and similar);
  - `node tools/check-frozen-roots.js engine` stays rc 0.
- Three more arms and three more mutants, each red: no depth gate, strings not skipped, loose block comment.
- Residual, now stated: a string or template literal that spans lines, a block comment, or a regex literal holding an unbalanced bracket miscounts the depth.
