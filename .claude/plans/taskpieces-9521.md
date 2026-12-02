# #9521: one command makes a task and its pieces; a parent starts folded

Card: https://github.com/joshualeestone/kosmos/issues/9521 (an agent's feedback, 2026-11-30).

## Measured on main 5a8d5aae69 (read, not run)
- Exists: parents (`--parent`), nesting and folding in the Tasks view (`taskNest`, `TSK.fold`, a fold button), "n of m subtasks done".
- Missing: folded by default (`TSK.fold` starts empty); one command for a parent and its pieces (both CLIs file one at a time).

## Design
1. engine/tasks.js `create` takes `pieces` (a list of titles): made inside the SAME `projects.mutate` as the parent, numbered after it, each
   with `parent` set to it. Every title is checked before the write, so one bad piece refuses all; at most 50; a blank line is skipped.
2. The task route passes `pieces` on and counts every task it makes against the per-agent valve, so a list is not a way round it.
   The answer gains `pieces: [numbers]`.
3. Both CLIs (`install/kosmos`, `tools/windows/kosmos-cli.js`): `kosmos task add <project> "<parent>" --pieces-stdin`, one title per
   line on stdin; refused with --parent? No: a piece list under an existing parent is the same thing one level down, allowed.
   --who goes to the parent AND its pieces (changed after review 1: unset pieces landed in another status group, so the
   one collapsed row the card asks for was lost). Weakest premise: that a list made with --who is all for that agent.
4. The Tasks view: a parent with children in the list starts folded; a person's own unfold is kept for the session as today's fold is.
   A child that matches a search, or a row waiting on the person, is never hidden by a default fold.
5. Tests: engine (atomic, numbering, refusals, the valve), both CLIs at parity, the page's default fold, one browser check.

## Not doing
- The project column (it nests and does not fold); measured later if asked.

## Review 1 (blind): 0 BLOCKER, 3 MAJOR, 6 MINOR, 1 NIT
Fixed: 1 PowerShell pipe refused; 2 the bounded stdin reader; 3 pieces go to --who's agent; 4 bytes that are not UTF-8 are kept; 5 a cap of 50
in both CLIs before anything is sent; 6 the 429 says what was asked, blanks not counted; 7 a family opened for a waiting row stays open;
8 help and usage in both CLIs; 9 an old board exits 1, the count is the board's; 10 the weak assertions.
Kept as they are: clearing a search refolds parents and drops ticks on rows no longer shown (a tick only covers a row on screen, the page's
existing rule); pieces later given to different agents move to their own status groups, as any subtask does today.

## Review 2 (blind): 0 BLOCKER, 1 MAJOR, 5 MINOR, 1 NIT
Fixed: 1 MAJOR the flag in the title's place is refused in both CLIs (the Mac one filed a task named after it); 2 the 429 for an ask that only
its pieces trip has its own true words; 3 the Windows PowerShell words are its own; 4 the agent is told its pieces' numbers; 5 open work under a
finished parent is not folded; 6 a list too long for one request is refused in words (bash); 7 tests for --who, a list that went quiet, a webhook.
Not done: a size cap on bash's read itself (the helper reads to the end; the list is capped at 50 after it). The page changed after the six
hosted checks (the closed-parent rule, unit-tested); CI runs them on the PR.
