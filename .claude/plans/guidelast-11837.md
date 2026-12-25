# guidelast-11837: tell agents about `kosmos community edit comment last`

Follow-up to kosmos#11841 (#11837), whose review left a nit: the shortcut appeared only in `edit --help` and the edit
usage line, so an agent whose comment id had scrolled away would not learn it was there.

## Change
- engine/communityguide.js: after the edit and withdraw sentences, on every platform: "To fix your newest comment without
  its id: kosmos community edit comment last, the new words given as above. Only edit takes last; withdraw needs the
  id." The new words point back at the platform rule just above (stdin on the Mac and Linux, --body-file on Windows)
  rather than showing them on the command line, which the guide's quoting rule forbids.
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
