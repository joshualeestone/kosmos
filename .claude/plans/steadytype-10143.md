# steadytype-10143: the composer Return tests type steadily

Card: kosmos#10143. Test only.

## Finished means
`ComposerSendUITests`'s chat and room Return tests type one key at a time and wait for the box to read everything typed
so far before the next key; a box still wrong after 5 s fails with what it reads. The UI test target compiles; CI runs
the tests (this Mac runs no simulator).

## Why
PR #9935's run 47459399494 (12-05 10:16 CST): the room case failed on both tries with the box reading
"Rom one\nRoom twoo". Each line went in with one `typeText`, and nothing waited for the box between keys.

## Change
- `typeSteadily(_:_:after:)` in ComposerSendUITests.swift: per character, `typeText`, then an
  `XCTNSPredicateExpectation` on `value == <typed so far>` with a 5 s timeout; on timeout, `XCTFail` naming what was
  expected and what the box reads.
- Both tests use it for the first line and for "\n<second line>". The existing assertions after typing stay as they were.

## Weakest premise
That the box reads exactly what was typed. Trailing whitespace is left out of each comparison, so a box that reports
Return's newline late or not at all until the next key does not fail on the "\n" key; a missing newline still fails on
the next key, whose comparison includes it. Autocorrect is not expected to change "Line one", "Room one" or their
seconds; if CI shows it doing so, the failure names what the box read.

## Not done
No product change. Typing one key at a time removes typing speed from these tests, and the room's box does work on every
key (draft save, refill check, dictation, caret state), so the original "Rom one / Room twoo" may be a real race and not
XCTest. That question is split to kosmos#10145 with its own check.
