# #9490: a single ~ is never a strike

Card: https://github.com/joshualeestone/kosmos/issues/9490 (Josh 11-30 12:47 CST, seen in the iPhone app). No private content here.

## Measured
- The board (web/index.html pjRichSpans) strikes only `~~` already: both renderers checked. Android opens the board's page, so it
  is right too (read in its code, not seen on a phone).
- The iPhone gives a message to Apple's Markdown reading, which strikes a pair of SINGLE tildes when the second follows a
  non-space: "(~$65k)", "\"~$65k\"", "—~$65k", "**~$65k**". The card's own sample, with a space before both, does not strike there.

## Change (ios/Kosmos/BoardLogic.swift inlineMarkdown, the one place a message's Markdown is read)
- Each lone ~ goes to the parser as a private-use character the message does not hold and is put back after, in words and
  addresses. `~~`, code, links and an escaped \~ are read as before. 2,000 tildes: 2 ms.
- Rejected: escaping with a backslash (shows inside code and <addresses>); clearing strikes afterwards (cannot tell ~ from ~~).
- Tests: ios/LogicTests/room (1002/1002; 8 fail with main's reading), web.tilde-9490.test.js (the board, and the same samples).
- Weakest premise: that the words Josh saw had one of those shapes; the message was not asked for.
