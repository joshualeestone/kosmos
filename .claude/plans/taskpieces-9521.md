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
   --who goes to the parent AND the pieces' own agent stays unset (weakest premise: said in the answer, so it can be overturned).
4. The Tasks view: a parent with children in the list starts folded; a person's own unfold is kept for the session as today's fold is.
   A child that matches a search or is the open task is never hidden by a default fold.
5. Tests: engine (atomic, numbering, refusals, the valve), both CLIs at parity, the page's default fold, one browser check.

## Not doing
- The project column (it nests and does not fold); measured later if asked.
