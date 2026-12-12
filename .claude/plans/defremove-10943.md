# kosmos#10943 slice 1: removing the default Claude account sticks

## Finished looks like
On a computer handed to someone else, pressing Remove on the first (default) Claude row takes that account off the
list for good, from the person's view: it is not shown, not checked live, not offered as a place to move an agent,
and nothing asks to sign in to it, even if a Claude session writes the same sign-in back into the folder. It comes
back when a different account appears in the folder, when the person finishes a sign-in on the default slot in
Kosmos, or when they press Show it under the Claude accounts.

## Cause (measured on 0.8.59's commit 2ecbce4001 and on main, sandboxed, made-up accounts)
- No agent on the default: Disconnect clears the sign-in and the row leaves the list.
- An agent on the default: Disconnect refuses and names the agent; the row stays. Every agent without an account of
  its own counts as on the default (server.js enumerateAgentsOnAccount), so a newly set-up computer always refuses.
That refusal is slice 2 (move the default's agents to another signed-in account in the same press). This slice makes
the removal stick and gives the row the look of removal.

## Changes
- engine/accounts.js: a record of the removed default account (email, organization id, time) in Kosmos's data folder
  (`store.ROOT/claude-default-removed.json`, mode 600). forgetAccount on the default writes it after clearing the
  sign-in. list() leaves the default out while it holds that same account (email case-insensitive; organization must
  match when both name one) and clears the record the first time it sees a different account there. hiddenDefault()
  and clearRemovedDefault() for the route and Settings.
- engine/connect.js: a sign-in finished on the default folder (writeState to connected with no configDir, a person's
  action only) clears the record.
- server.js: GET /api/accounts carries `claudeDefaultHidden` while something is hidden; POST
  /api/accounts/claude/default/show clears the record. The default's success sentence says it stays removed.
- web/index.html: the default Claude row's control reads Remove (confirm "Remove it?", spoken name to match) with a
  title saying what it does; one quiet "1 Claude account removed from this computer. Show it" line while hidden.

## Why list() is the right place
Every live check, the machine banner, the move-agent picker and the per-row badges read accounts.list() (or listLive
over it), so leaving the row out there silences all of them at once. Agents still configured on the default are not
silenced by this; slice 2 moves them off before the removal happens.

## Tests
- engine/accounts.default-removed-10943.test.js (6): write-back stays hidden, case, org, different account ends it,
  undo, refused remove records nothing, no sign-in records nothing. Control: 2 fail against main's accounts.js.
- engine/connect.test.js (2): finished default sign-in ends it; CONTROL a labelled sign-in does not. Control: fails
  without the connect.js change.
- server.default-removed-10943.test.js: the full route path. Control: fails at the write-back step with main's engine.
- Updated: server.forget-claude-1659 (new sentence), web.account-qualifier (Remove label, spoken name, confirm).

## Weakest premise
That hiding by identity is enough: if a Claude session on the folder keeps writing the old sign-in, an agent left on
the default still runs on it. Slice 2 is what moves those agents off.

## Screens
Button label and one hint line; asserted by rendering the row expression (web.account-qualifier). No shot: no
existing screen seeds a signed-in Claude account and the leak guard stops on any email.

## Slice 2 (same PR, per Splinter 17:29: slice 1 must not ship without it)
- web/index.html, the Disconnect/Remove row handler: on the DEFAULT Claude row a refusal that names agents re-arms
  as "Move N agents to <account> and remove?" when another Claude account is a bulk-move target
  (`acctBulkTarget`, the same test Settings' Move uses). The next press runs `moveAccountAgents` (the existing bulk
  move, Guide included: the server's move does not refuse it, only Settings' Move list leaves it out) and then
  sends the removal again as a plain Remove, which the server re-checks. A move that leaves an agent behind is not
  offered again; the line says what moved and that nothing was removed. With no account to take them it says to
  sign one in first. The default row never gets the stop offer; non-default rows keep it unchanged.
- Target choice: the first Claude account Move would accept, named in the button. Weakest premise: with several,
  the person cannot pick in this press; Move on the row still lets them pick, then Remove.
- Test: web.default-remove-move-10943.test.js runs the real handler (lifted by brace matching) against a fake row,
  fetch and move: the whole three-press flow, a partial move, no target, and a CONTROL non-default row. Control: 3 of
  4 fail on the page before slice 2.

## Review round 1 (Opus, blind): 1 blocker, 4 warnings, 4 nits
- BLOCKER docs/browser-checks/render-accounts-openai.js expected Disconnect on the default row: now asserts Remove,
  its confirm and its spoken name.
- W: a sign-in written back without its email ended the removal: now only a different, non-empty email ends it.
- W: the stop path's recovery sentence promised reconnecting on the main folder: reworded (the folder is not signed in).
- W: "if it signs in here again" contradicted Kosmos's own sign-in ending the removal: now names a Claude session.
- W: first-run checked the removed account live and called it connected: it now skips a hidden default (test added).
- N: the Delete door on the default records the removal too and says the same; the hint line says the account is
  signed in again and hidden.
- N, left: a failed write of the record is silent (it returns false); the record is per data folder, so a second
  Kosmos world on the same home would not share it. Both noted on the card.
