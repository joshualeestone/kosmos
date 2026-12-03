# startwhy-9744: a failed Windows start says why (kosmos#9744)

## Problem
On Windows, `createAgent`'s "started it" step kept only a boolean. `win32StartViaJob` returned the reason (from
registering the startup job, from `schtasks /Run`, or from the supervisor never writing its ownership row), but the
step dropped it. So a create came back "partial" with no cause in the API response, in created.jsonl or in board.log
(Homer, on a source sandbox at 50286cfd76; the sandbox guard printed null, so it is not that).

## Change
- `win32StartViaJob` adds `at` ('register' / 'run' / 'supervisor') to every failure it returns. A throw from inside
  it is caught in createAgent's step and recorded as "starting it: <message>".
- `win32StartFailure(r)` gives `act` (which act failed, in words) and `full`, "<act>: <reason>": the first line, no
  carriage return (win32job cuts schtasks' CRLF output at the newline), cut to 200 characters.
- The Mac arm keeps launchctl's first line. The real runner is execFileSync, which THROWS on a refused bootstrap
  with launchctl's text on the error's stderr, so the bootstrap call is caught there.
- On a failed start, on every platform, `createAgentInner`:
  - puts the reason on the failed "started it" step (`because`) and on the outcome (`startBecause`), with any path
    replaced by <path> (`withoutPaths`), because the create response can reach a browser on another device through
    the relay;
  - hands createAgent the line as given (`startBecauseFull`), which created.jsonl records as `startBecause`;
    createAgent then removes it from the response;
  - writes one stderr line, `[create] <name>: could not start it (<reason as given>); ...`, which is board.log.
    This line is new on Linux and the Mac too.
- The sentence a person reads: on Windows it names only the act ("(registering its startup job did not work)"). A start that threw has no act to name, so its sentence adds nothing. On
  the Mac it is as it was. On Linux it carries systemd's reason as before, now with paths replaced like startBecause,
  since the same response carries both.
- `withoutPaths`: from anything that starts a path (a drive, any backslash with the word before it, so an account
  such as DESKTOP-X\jane goes too, / or ~name/ not inside a word, file:) the rest
  of the line becomes <path>. Decided after three review rounds each found a path shape that a narrower cut leaked
  (a space, an unclosed quote, a bracket as in "Program Files (x86)"): no character reliably ends a path, and the
  reason is one line, so what goes is only what follows the path. It also cuts ordinary "/switch" text such as
  "SCHTASKS /?"; created.jsonl and board.log keep the whole line. A path with no root at all (`Users\jane\...`)
  is not recognised; the reasons these acts produce name rooted paths.
- A throw inside win32StartViaJob after the job was registered is undone by rollBack({ unload: true }), whose win32
  arm ends and removes the job (create.js rollBack).

## Not changed
`installJob` (adoption and repair) already passes the reason through. The rollback is unchanged.

## Test
`engine/create.win32-startwhy-9744.test.js` injects the platform with the job seams stubbed (the same approach as
create.win32-launch-570.test.js). Arms: each of the three Windows failures; a reason carrying a quoted path, an unquoted path
with a space in it, and a UNC path (kept out of the response and the sentence, kept in created.jsonl); a Windows start that throws; a Mac bootstrap that throws as
execFileSync does; and a control that a working start writes none of it. Mutants, each red: Windows capture dropped,
the full reason in the sentence, the Windows catch removed, the Mac catch removed, no path scrubbing, the old
narrow scrubber, no UNC rule, and the unscrubbed line left in the response.
A Linux arm in create.linux-4918.test.js: systemd's reason naming "/home/jane doe/..." reaches no part of the
response; its mutant (Linux sentence unscrubbed) is red. The thrown Windows start asserts the rollback removed the job.

## After merge
Homer reruns the create on the Windows sandbox, reads the board.log line, and reruns the #9743 board check.
