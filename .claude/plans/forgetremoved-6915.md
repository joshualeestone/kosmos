# forgetremoved-6915: forget a removed agent that nothing is left to restore (kosmos#6915)

## The question
The promote's agent-spawn gate (#6906) leaves two throwaway agents in the board's removed list per run, each with a
Restore that cannot work (their job and folder are deleted). There was no route to forget a removed-list entry.

## Change
- `engine/remove.js` `forgetGone(name)`: refuses a name it cannot act on or an unreadable list; `not_removed` when
  the name is not in the list; `restorable` when the agent's start job (`jobFor`) or its worker folder
  (`existsExactly(create.workerDir)`) is still here; otherwise the existing `forget` drops the record.
- `server.js` `DELETE /api/removed/<name>`: 200 forgotten, 404 not in the list, 409 still restorable, 500 otherwise.
  Board-token gated as every non-listed route is (not on the agent-token list).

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
