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
- A leftmost `;` followed only by whitespace or a comment, read per line: still linear (the reader's no-backtracking rule, arm 6), no tokenizer.
- Rejected: stopping at the first `;` anywhere on the line. It would end `'a;b' + os.homedir()` early and hide the root (a false negative, the direction this gate must not err in).

## Weakest premise
A string literal that ends in `; //...` on a line with no real terminator would read as the statement's end. That is contrived, and the brace counter below it has the same residual.

## Measured
- test-frozen-roots.sh all pass. Mutants:
  - the old `;`-at-line-end rule fails 2 arms;
  - not cutting the comment fails 1 arm.
- `node tools/check-frozen-roots.js engine`: rc 0.
- On #9564's engine/win32job.js, main's checker flags FOLDER_MEMO (rc 1) and this branch's does not (rc 0).
