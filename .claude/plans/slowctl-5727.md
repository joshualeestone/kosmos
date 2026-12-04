# kosmos#5727: the #8191 slow-request control depended on the event loop being idle

## What failed

`#8191 control: with a small limit, the slow-request line lands in front of the JSON and breaks the parse`
(`server.slowrequest-runner-8191.test.js`) went red on CI on a pull request that does not touch it:
`the control wrote no slow-request line`, actual `{"code":400,"ms":151}`.

## Why

The test's child is one process holding both the board and the client that calls it, so they share one event loop.
The client wrote the headers and set a timer to send the body 60 ms later; the board starts its clock when it reads
the headers. When the loop was busy for longer than the delay, the timer was already due, the board read headers and
body together, and rightly measured a fast request: no line.

## The change

One line in the child script: the body's delay starts when the board has seen the request
(`srv.once('request', ...)`), not when the client wrote it. The board's own handler was added first, so its clock is
running when the timer starts, and a timer does not fire early. Only the test file changes.

## Measured

- The file as changed, three runs: 3 pass, 0 fail each.
- Control, copies outside the repository with the child's event loop held for 150 ms right after the headers are
  written: without the change, red twice of twice with the CI message; with it, green three of three.

## Calls

- Rejected: a longer delay. It widens the margin and keeps the dependence on an idle loop.
- The third test in the file (a 5.3 s body) uses the same helper and gets the same change; its `ms >= 5000` premise
  is the client's clock and is unchanged.

## Weakest premise

That a busy loop is what happened on CI. The control reproduces the CI message and the `ms` shape exactly; it does not
show what the runner was doing.

## Not measured

Windows. The test file runs there too; `srv.once('request')` is plain Node and the same on every platform.
