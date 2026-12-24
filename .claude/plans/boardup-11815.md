# boardup-11815: boardUp can take a stranger's 200 for its board (kosmos#11815)

## Problem
browser-checks-board-up-11590.test.js test 1 picks a free port, closes it, and its board binds it only at 1500 ms.
Another test in the same parallel shard can take the port in between and answer /api/status 200; boardUp returns on
any 200 while the board is alive, so the test returned at 1270 ms on CI (job 159189305580, a JSON-only PR).

## Decision
- boardUp takes an optional `isMine(body)`: a 200 whose body it does not recognise is not the board's, and boardUp
  keeps asking (the last-seen reason says "something else answered 200 on its port").
- Test 1's board names itself with a random token and passes `isMine`.
- New test: a stranger answering 200 on the port while the board starts is not taken with isMine, and IS taken
  without it (the control reproduces the CI shape).
- Rejected: adding a pid or token to server.js's /api/status so the 26 real checks (the files under docs/browser-checks that call boardUp, the lib itself not counted) could use isMine. It is a product
  change that exposes a process detail through every status read, for a race not yet seen on a real check.
  Weakest premise: that real checks rarely meet it (server.js binds within milliseconds of start, so their gap is
  far shorter than this test's 1500 ms). If a real check goes red this way, the next step is that token.
- Rejected: listen(0) in the test board. The test is about refusals before the board binds, so the port must be
  free and unbound for 1500 ms; a free-then-bind gap is the thing under test.

## Also changed (from review)
- Test 1 starts again on another port (up to 3 tries) when a stranger still holds its port at 1500 ms: the board exits 7.
- A timeout on an ask the deadline cut short keeps the earlier asks' reason in the error; a slow-stranger test guards it.

## Known, not changed
- Tests 2, 6 and 7 in the same file pick a port free and leave it unbound for a short window, so a stranger's 200 could
  still be taken there. Shorter windows than test 1's; not seen on CI.
- server.js's own start-to-bind time was not measured, so "a far shorter gap" for the real checks is reasoned only.
