# startwhy-9744: a failed Windows start says why (kosmos#9744)

## Problem
On Windows, `createAgent`'s "started it" step kept only a boolean. `win32StartViaJob` returned the reason (from
registering the startup job, from `schtasks /Run`, or from the supervisor never writing its ownership row), but the
step dropped it. So a create came back "partial" with no cause in the API response, in created.jsonl or in board.log
(Homer, on a source sandbox at 50286cfd76; the sandbox guard printed null, so it is not that).

## Change
- `win32StartViaJob` adds `at` ('register' / 'run' / 'supervisor') to every failure it returns.
- `win32StartFailure(r)` gives `act` (which act failed, in words) and `full`. `full` is "<act>: <reason>": the first
  line only, with no carriage return (win32job cuts schtasks' CRLF output at the newline), cut to 200 characters.
- On a failed start, `createAgentInner`:
  - puts the full reason on the failed "started it" step (`because`) and on the outcome (`startBecause`);
  - records it in created.jsonl as `startBecause`;
  - writes one stderr line, `[create] <name>: could not start it (<reason>); ...`, which is board.log.
- The sentence a person reads: on Windows it names only the act ("(registering its startup job did not work)"),
  because a reason can carry a file error's message and its path (win32job's definition write, win32anchor). On
  Linux and the Mac it is as it was.
- Decided: the step's `because`, the outcome's `startBecause`, created.jsonl and board.log carry the RAW first line,
  path included (on the Mac, launchctl's line can name the plist). The card asks for the cause in exactly those
  places, all of them stay on this computer, and no screen renders the step's `because` today. If a screen ever
  shows it, it must take `act` only.
- The Mac arm now keeps launchctl's first line too, so its board.log line is not "no reason was recorded" when
  launchctl gave one.

## Not changed
`installJob` (adoption and repair) already passes the reason through. The rollback is unchanged.

## Test
`engine/create.win32-startwhy-9744.test.js` injects the win32 platform with the job seams stubbed (the same
approach as create.win32-launch-570.test.js). It forces each of the three failures and asserts the reason is in the
step, the sentence, created.jsonl and the stderr line, with a control that a working start writes none of them.
Mutant (reason not captured): 3 of 4 tests fail.

## After merge
Homer reruns the create on the Windows sandbox, reads the board.log line, and reruns the #9743 board check.
