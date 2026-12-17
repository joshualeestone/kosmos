# kosmos#11392: Delete clears an agent's self-reports

**Posture:** production

## Problem
`delete-leftover` frees an agent's name but leaves `<store>/selfreports/<name>.jsonl`. A new agent made later under that
name reads the old one's newest report as its own card state (`status.js` reads `selfreport.read(name)`). Measured on
Windows 0.8.64 (Homer, 2026-12-17): an old Grok agent's automatic `blocked / provider api (authentication_failed)` line
made a new same-named agent read Sign-in Issue from birth; `chat.js` `signinHeldVerdict` then held every message, so no
turn could run to write a newer line. A restart did not clear it. Moving only that file aside released the held message
in 35 s.

## Change
- `engine/selfreport.js`: `forget(name)` removes `fileFor(name)` (force, so an absent file is success) and drops the
  name's `LOST_TIMES` cache entry.
- `engine/delete-leftover.js`: call it beside `liveness.forget`, best-effort like its neighbours.
- `engine/create.js`: call it again beside `liveness.forget` before a new agent takes the name, the same backstop its
  neighbours have, so a file a Delete before this fix left (every 0.8.64-and-earlier box) cannot poison a new agent.
  Create already refuses a name on the removed list, so no card owns the file at that point.
- A file that would not go is said in the log in both places (as the kept-messages step does).
- Removal (`remove.js`) is unchanged: a removed agent can be restored and keeps its reports.

## Design choice
Delete the file rather than move it to the Recycle Bin: its neighbours (liveness, crashloop, stuckterminal, kept
messages) are deleted the same way, and the reports are Kosmos's own bookkeeping, not the person's files (the folder,
profile and picture go to the Bin). Rejected: create writing a `started` row (leaves a dead agent's history attributed to
a new one), and status ignoring an auto block whose instance is gone (fixes only this one symptom of the stale file).

## Tests
`engine/delete-leftover.test.js`: a blocked report on file, Mac delete, file gone and read no longer blocked, with a
bystander agent's report kept as the control; forget on a name that never reported returns true; a file that will not go
(a folder in its place) makes forget return false, is said in the log, and the delete still completes.
`engine/create.test.js`: a new agent under a name with an old blocked report does not read it (bystander control).
Control runs: without the delete-leftover line the first test fails ("the self-report file outlived the delete");
without the create line the create test fails ("born reading the old agent's block"); without the log line the
will-not-go test fails ("nothing said in the log").

## Mac
Shared engine code; the test drives the Mac delete path (Splinter asked for the Mac proven in the same PR).
