# #9490: a single ~ is never a strike

Card: https://github.com/joshualeestone/kosmos/issues/9490 (Josh 11-30 12:47 CST, seen in the iPhone app). No private content here.

## Measured
- The board (web/index.html pjRichSpans) strikes only `~~` already: both renderers checked. Android opens the board's page, so it
  is right too (read in its code, not seen on a phone).
- The iPhone gives a message to Apple's Markdown reading, which strikes a pair of SINGLE tildes when the second follows a
  non-space: "(~$65k)", "\"~$65k\"", "—~$65k", "**~$65k**". The card's own sample, with a space before both, does not strike there.

## Change (ios/Kosmos/BoardLogic.swift inlineMarkdown, the one place a message's Markdown is read)
- iOS never strikes a run of three or more tildes. Each lone live ~ goes to it as a longer run than the message could hold (the
  longest stretch of ~ and \ in it, plus 3) and is one ~ again after, in words and addresses. `~~`, code, links, escapes: as before.
- Rejected: a private-use stand-in (the first version: not punctuation, so "~**$65k**" showed its asterisks; review 1 MAJOR);
  backslash escapes (show inside code and <addresses>); clearing strikes afterwards (cannot tell ~ from ~~).
- Tests: ios/LogicTests/room; web.tilde-9490.test.js (the board, and the same samples). 8 of the checks fail with main's reading.
- Fuzz (scratch, not committed): 41,797 random messages that iOS strikes nothing in: 0 differences from iOS's own reading.
- Behaviour kept on purpose: `~~a ~5 and ~6~~` is one strike (iOS used to break it up).
- A message made to be slow (over 100,000 characters of run) is read as iOS reads it.
- Weakest premise: that the words Josh saw had one of those shapes; the message was not asked for. Not seen on a phone yet.

## Review round 1 (12:57 CST 11-30): 0 BLOCKER, 1 MAJOR (emphasis beside a tilde), 4 MINOR, NITs
All answered by the change of method above (email autolinks, percent bytes, escaped neighbours), plus reading by code point.

## Review round 2 (13:05 CST 11-30): 0 BLOCKER, 1 MAJOR, 2 MINOR, 2 NIT
- MAJOR fixed: iOS reads tildes a hundred at a time, so a run of 101 can strike; a message whose run would reach 100 is left to iOS.
- MINOR fixed: entity tildes counted. Accepted: 101 tildes in a row and one lone one can strike, as before; `~~~[](u)~~~` joins.
