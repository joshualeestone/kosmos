# forgetremoved-6915: forget a removed agent that nothing is left to restore (kosmos#6915)

## The question
The promote's agent-spawn gate (#6906) leaves two throwaway agents in the board's removed list per run, each with a
Restore that cannot work (their job and folder are deleted). There was no route to forget a removed-list entry.

## Change (as it stands; the review sections below are the history)
- `engine/remove.js` `forgetGone(name)`, asking what `restore` asks:
  - `bad_name` (unsafeToActOn) -> 400; an unreadable list -> `refused` -> 500; not in the list -> 404;
  - `running` (a card cleared with its session left running on purpose) -> 409;
  - `unchecked` on Windows (a task gone and a task not queried read the same there) -> 409;
  - `restorable` when the record's job would still start it (label + `jobOps().startableGone`, as restore asks) or
    its worker folder is still here -> 409, worded from what is left (files, a way to start, or both); `blocked` when
    restore itself would refuse (its account folder gone) -> 409 with restore's way out;
  - `dry_run` (DRY_RUN with no runner writes nothing) -> 200 `{forgotten:false, dryRun:true}`;
  - otherwise the existing `forget` drops the record -> 200 `{forgotten:true, name}`. Sentences say the shown name.
- `server.js` `DELETE /api/removed/<name>`, board-token gated (on no agent-token list).
- `server.test.js`: the throwing-engine test includes the route.

## Decided
- Refuse while a Restore could still work. The record is what hides the agent; forgetting it with the job or folder
  still here would put the agent back on the board, which a person forgetting a removal does not want. Such a removal
  is undone with Restore or kept. Would change my mind: a product call that "forget" should also delete what is left.
- The gate (tools/staging-agent-online-check.sh) is not changed here: on main it creates agents and does not remove
  them; the remove-then-tidy version is #6906's, still open. #6906's tidy step calls this route; said on the card.

## Tests
- `server.forget-removed-6915.test.js`: gone -> forgotten and only it (a second call 404); worker folder left -> 409,
  still listed; start job left -> 409, still listed; unknown name -> 404, nothing changed. The board runs DRY_RUN,
  so a command runner is set (forget() writes only with one). Mutation: the restorable check removed -> 2 red.
- Existing removal tests: 48/48 (root-level) and 142/142 (engine and server) pass.

## Review 1 (sonnet)
- WARNING fixed: "something would still start it" now asks exactly what `restore` asks (the stored record's label and
  `jobOps().startableGone`, per platform) instead of `jobFor`, so the two cannot disagree about one agent. A record
  whose plist is gone is forgotten (CONTROL test); one whose plist is there is refused (test; mutation red). A
  folder-only removal is still refused: Restore works for it (it says it will not start on its own), so no row is
  stuck. A job restore would refuse for a missing account folder gets its own 409 sentence (not "Restore it").
- WARNING fixed: a DRY_RUN board with no runner answered "forgotten" without writing; it now answers
  `{forgotten:false, dryRun:true}` (test).
- WARNING fixed: the answer names the cleaned name the engine acted on (test).
- WARNING fixed (tests): a bad %-encoding is a 400; no agent-token route list names the route (source check with a
  control); server.test.js's throwing-engine test now includes DELETE /api/removed/<x> (passes).
- WARNING noted: forgetGone reads the list, then forget re-reads and rewrites it. A remove between them keeps its
  record (forget rewrites from its own read); a restore after the check means forgetting an agent that came back,
  which is harmless. Considered, not locked.
- NITs wait: the route's shape beside /api/agent/<n>/restore; detail on the 500 arm (as the sibling routes).

## Review 2 (opus)
- WARNING fixed (a running agent could come back): a card cleared with its session left running on purpose (the
  untied override, `leftRunningByChoice`, `label: null`) usually has no folder or job, so it was forgotten and the
  running card reappeared. Now refused ("running", 409). Test; mutation red.
- WARNING fixed (Windows fails open): win32's "task gone" folds "schtasks would not answer" into gone. Forgetting is
  not offered on Windows ('unchecked', 409, said plainly). Would change my mind: a win32 presence check that keeps
  "unknown" apart.
- WARNING fixed: the job tests are Mac-only (jobOps follows the platform); skipped elsewhere, so a Linux runner is
  not red for the wrong reason.
- WARNING fixed: the plain 409 sentence said "Restore it", untrue when another agent took the folder (restore refuses
  then). It now says only what is true ("still has its files on this computer ... forgetting it would put it back on
  the board"). "Blocked" is restore's own predicate, ungated.
- WARNING fixed: the blocked 409 now gives restore's way out ("Add that account back under the same name, then
  restore it"). Test with a real plist naming a missing account folder; mutation red.
- CONVENTION fixed: sentences use the shown name from the record (test), `name` stays the cleaned one.
- NITs fixed: comments on why forgetGone's own DRY_RUN check is load-bearing, and on forget re-reading the list.

## Review 3 (sonnet)
- WARNING fixed: a name the engine cannot act on was a 500; now `bad_name` -> 400 (test; mutation red).
- WARNING fixed: the route-list test read only each declaration's first line (AGENT_TOKEN_ROUTES spans three); it now
  reads each through to its end, with a CONTROL that a body entry (POST /api/msg) was read (mutation adding the route
  on a body line: red).
- WARNING fixed: on Windows the Mac/Linux cases are skipped and a Windows case asserts `unchecked` (runs there only).
- WARNING fixed: the 409 now says what is left (its files, a way to start, or both); tests on both shapes. `blocked`
  needs a job (restore reads the account from it).
- NIT fixed: the plan's Change section; punctuation owned by the engine's sentence. NIT noted for #6906: a repeated
  forget answers 404, so its tidy step should read 404 as "already gone".

## Review 4 (opus)
- WARNING fixed: a partial removal (`stopped: false`, we did not stop it) was forgettable; the removed list's acting
  readers would then treat a possibly running agent as live. Refused as "running" (test; mutation red).
- WARNING fixed: "would something start it" read only the record; a job on disk under the name (jobFor, which the
  board's other sources read) now also keeps the row (test with a null-label record and a plist; mutation red).
- NIT fixed: the folder check uses fs.existsSync, as the board's readers do, so a case variant counts as present
  (errs toward keeping the row).
- NITs wait: the same-name race between the judged read and forget's write; a Linux unit case; the combined
  "files and a way to start" sentence untested; detail on the 500 arm (as siblings).

## Review 5 (sonnet)
- Confirmed: the gate's throwaway agents (clean remove: stopped true, label and plist recorded) are forgotten once
  their plist and folder are gone, on Mac and Linux (traced).
- WARNING fixed: the "running" sentence was wrong for a partial (its card was never cleared); now neutral ("may still
  be running").
- WARNING noted for #6906 (said on the card): on Windows every answer is 409 unchecked, so its tidy step must read
  409 as "kept on purpose", not as a failure that stops the run. The route's comment says how a tidying caller reads
  404 and 409.
- WARNING fixed: a comment on jobFor asking the current world and why the Windows return keeps that safe.
- NITs wait: tests for an unreadable list and a failed write.
