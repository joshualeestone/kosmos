# startwhy-9744: a failed Windows start says why (kosmos#9744)

## Problem
On Windows, `createAgent`'s "started it" step kept only a boolean. `win32StartViaJob` returned the reason (from
registering the startup job, from `schtasks /Run`, or from the supervisor never writing its ownership row), but the
step dropped it. So a create came back "partial" with no cause in the API response, in created.jsonl or in board.log
(Homer, on a source sandbox at 50286cfd76; the sandbox guard printed null, so it is not that).

## Change
- `win32StartViaJob` adds `at` ('register' / 'run' / 'supervisor') to every failure it returns.
- `win32StartFailure(r)` turns that into "<which act>: <reason>": the first line only, with no carriage return
  (win32job cuts schtasks' CRLF output at the newline), cut to 200 characters as the Linux reason is.
- On a failed start, `createAgentInner`:
  - puts the reason on the failed "started it" step (`because`);
  - adds it to the outcome sentence, which `recordBirth` writes to created.jsonl;
  - writes one stderr line, `[create] <name>: could not start it (<reason>); ...`, which is board.log.
- Linux keeps its existing reason, now through the same three places. A start that threw still shows no raw error
  to the person; the board.log line says no reason was returned.

## Not changed
`installJob` (adoption and repair) already passes the reason through. The rollback is unchanged.

## Test
`engine/create.win32-startwhy-9744.test.js` injects the win32 platform with the job seams stubbed (the same
approach as create.win32-launch-570.test.js). It forces each of the three failures and asserts the reason is in the
step, the sentence, created.jsonl and the stderr line, with a control that a working start writes none of them.
Mutant (reason not captured): 3 of 4 tests fail.

## After merge
Homer reruns the create on the Windows sandbox, reads the board.log line, and reruns the #9743 board check.
