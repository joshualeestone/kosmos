# connfoundflake-11995: the connfound store check no longer matches a timestamp

Card: #11995 (filed and claimed by Mona Lisa, 2026-12-30).

## Finished looks like
server.connfound-8519.test.js "the error line is only sorted, never kept" passes whatever time it runs at, and still
fails if the error line reaches connfound.json.

## Cause
The test asserted the raw store does not contain '32601'. engine/connfound.js stores `at: now`, a millisecond time,
whose 13 digits can hold 32601 (about 9 in 100,000 runs). Seen on PR #11993, run 52745576397, at 1798632632601.

## Change
Assert on '-32601', the code as the error line writes it ("MCP error -32601: ..."). A stored number never carries a
minus sign. 'Unknown tool' and the token stay in the list.

## Checked
- Clock pinned to 1798632632601 (a --require preload replacing Date.now): main's test fails with "32601 is not in the
  store", the fixed test passes (4 of 4).
- Real clock: 4 of 4 pass.

## Weakest premise
That nothing else the store writes can contain "-32601". In this test it cannot: engine/connfound.js noteToolFailure passes
record only service and action (from the tool name), a fixed outcome, the session name, how and now, so note is empty and
nothing from the error line is stored. On the hand-record route service and action are caller-chosen strings, which this
test does not use.
