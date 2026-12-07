# bannerwait-10365: a slow Windows board start is not a red, and a missing banner says why (kosmos#10365)

**Done when:** a boot test whose board prints no start line fails with how the wait ended (timed out after N ms, or
exited with code X) and the board's stderr and stdout; and the wait on Windows is long enough that a slow hosted
runner is not a red, while a board that never starts still fails within the minute.

## Why
server.connections-refresh-1649.test.js failed on hosted Windows shard 3 on #10316 (iPhone files only) and #10173
(no board code), each after exactly 8 s, the shared runUntilBanner limit, while twelve other PRs and main passed it in
1 s. The failure printed only the board's first stdout line, so it could not say whether the board was slow, stuck
or had crashed.

## Change
- test-support/board-child.js: BANNER_TIMEOUT_MS is 30 s on win32 (8 s elsewhere, unchanged). runUntilBanner's
  result adds `ended` ('banner' | 'exit' | 'timeout'), `waitedMs` and `code`. New `whyNoBanner(r, what)` builds the
  failure message.
- The four boot tests that assert the banner use whyNoBanner as their message: connections-refresh-1649,
  dmfiles-refresh-3614, supervisor-refresh, policy-refresh-5534.
- test-support.board-child.test.js: the three endings, the message for each, and the Windows limit.

## Weakest premise
That the two reds were a slow start and not a stuck one: nothing recorded which. 30 s tells the two apart on the next
red, and whyNoBanner now prints the board's stderr either way.

## Not in this change (review round 1)
- server.you-refresh-1071, server.reports-refresh-1676 and server.projects-refresh-9466 also run on Windows and use
  runUntilBanner without asserting the banner: they get the 30 s wait, but a real timeout there still fails on a file
  assertion with no reason. A follow-up can give them whyNoBanner too.
- The 8 s limit off Windows stays unscaled by KOSMOS_TEST_TIME_SCALE; connections-refresh-1649's own comment records Mac
  crossings under full-suite load. tools/windows-tests.js never sets the scale, so a scaled value would not have
  helped Windows, which is this card.
