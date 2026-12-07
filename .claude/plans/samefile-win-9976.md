# kosmos#9976: the Windows report hook tells an agent about to overwrite another agent's fresh project file

**Posture:** production. Follows #9950 (PR #10003, merged as 44499e884f): the board's `?as=hook` answer is that
change. Rebased onto main 12-05.

## Goal
On the Mac, #9950 tells the agent about to write a project file that another agent on the project wrote it minutes
ago. On Windows, `engine/kosmos-report-hook.js` cancelled the keep answer unread (#8014), so a Windows agent is told
nothing.

## Done when
1. `keepCopy` asks `POST /api/undo/keep?as=hook`, reads the answer within its existing timeout, and the hook prints
   the PreToolUse JSON when the board gives one, alone on one line; anything else prints nothing.
2. A body that never finishes holds the edit for at most KEEP_BODY_MS (500 ms) after its headers, prints nothing, and
   does not hold the run (#8014's stalled-body test, and this change's own, both bounded).
3. `engine/kosmos-report-hook.exit-8014.test.js` and this change's spawn tests run on the real Windows runner.

## Design
- **The body is read only on a 200**, through `readBounded`: at most KEEP_BODY_MS (500 ms) and KEEP_BODY_BYTES
  (4096), then the rest is cancelled. In practice min(KEEP_BODY_MS, what is left of the 3 s keep bound): the fetch's
  abort still covers the read, and a read it cuts short drops the notice. A notice is also dropped if it does not
  parse as JSON. A refusal is cancelled unread, as before. The fetch's own abort (the 3 s keep
  bound) still covers the whole call.
- **Passed on only when it is one PreToolUse hook JSON line** (`keepHookLine`), as the Mac CLI and hook check: an
  older board answers JSON (`{"kept":...}`), which is dropped; so is a half line from a body cut short.
- **Printed right after the keep call**, before the report; no other PreToolUse writer prints on this path.
- **exit-8014 is put on the Windows list (ALSO)**: it has no Windows signal in its text, so the runner never ran it,
  though #8014's crash was a Windows one and this change is exactly what it guards. Pinned in
  windows-tests-1777's only-by-line list.

## Cost, named
A board whose keep answer stalls mid-body now holds the edit up to 500 ms more than on main (main cancelled at once).
Within the 3 s keep bound, and only when the board is already misbehaving: the board writes the notice with its
headers in one go, so a healthy answer is whole at once. Rejected: 1 s (the first draft). #8014's spawn test allows
1950 ms after the keep call, and 1 s left a loaded Windows runner (#8968 saw a 2x slowdown) under 1 s for the next
proof and request (review 1).

## Rejected
- Reading the body with `res.text()` as takeFileNotices does: unbounded on a stalled body until the 3 s abort, which
  is the #8014 failure shape (the run's tail past its 2 s backstop).
- A separate request for the notice: one more round trip on every edit.

## Merge gate
The PR's Windows job must be green with `engine/kosmos-report-hook.exit-8014.test.js`, this change's spawn tests
(`engine/kosmos-report-hook.win32-samefile-9976.test.js`) and the real-server arm in `server.samefile-9950.test.js`
(selected by its skipOnWin32 call; the hook as a child against the real as=hook route) in its executed list: exit-8014 joins the required Windows job here for the first time, and its stdin and tail timings
have never been measured on a Windows pipe. A green job that did not execute them is not the gate.

## Weakest part, named
The Windows runner is the only place the spawn tests meet Windows' node and sockets; I have not seen them there yet
(CI will). And as on the Mac, Claude Code shows a PreToolUse additionalContext after the edit has gone through: it
tells the agent at once whose work it replaced, it does not stop the overwrite.

## Tested
- engine/kosmos-report-hook.win32-samefile-9976.test.js (6): the line filter; the notice printed alone through main();
  nothing for empty, older-board JSON, a refusal, a body too long, two lines, a throw; a real child process printing
  the notice from a loopback board, and one whose body comes 100 ms after its headers; a body cut short and stalled
  prints nothing, waits at least KEEP_BODY_MS and less
  than the 1950 ms bound.
- server.samefile-9950.test.js (+1): the real Windows hook, as a child, against the real server: nothing for the first
  writer, the notice naming it for the second.
- Existing tests now pin the `?as=hook` query (keepcopy-5812, board-proof-1765).
- Controls: main's hook fails 4 of the 5 new tests written first (the sixth, a body after its headers, came later and was not
  re-run against main; it needs the notice printed, which main never does) and the real-server arm; a 2600 ms body bound fails both stalled-body
  tests (this one and #8014's).
- Neighbours: every kosmos-report-hook test, windows-tests-1777, and #9950's: 174/174.
