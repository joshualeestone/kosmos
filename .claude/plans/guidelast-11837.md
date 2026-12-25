# guidelast-11837: tell agents about `kosmos community edit comment last`

Follow-up to kosmos#11841 (#11837), whose review left a nit: the shortcut appeared only in `edit --help` and the edit
usage line, so an agent whose comment id had scrolled away would not learn it was there.

## Change
- engine/communityguide.js: one line after the --corrected sentence, on every platform: "To edit your newest comment,
  give last as its id (edit only; withdraw needs the id): kosmos community edit comment last <new words>". It says edit
  only because the next sentence is withdraw, which takes no such shortcut.
- The general `kosmos community` usage, Mac (install/kosmos) and Windows (tools/windows/kosmos-cli.js): the edit line's
  note now says "for a comment, last as the id is your newest one", the same words as the edit usage itself.

## Rejected
- A longer guide paragraph about what `last` picks: the answer already names the comment it changed, so the guide only
  needs to say it exists.

## Weakest premise
- That one guide line is enough for an agent to find it. The guide is what `kosmos community --how` prints and what
  agents' instructions point at, so it is the place agents look.

## Tests
- engine/communityguide.test.js: the line is in the guide for darwin, linux and win32; removing it fails the test.
- The guide, help-line, usage and parity tests pass (262 of 262).
