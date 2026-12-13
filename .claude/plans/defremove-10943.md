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

## Review round 2 (Sonnet, blind): 0 blockers, 4 warnings
- W2: the removal went out after a partial move: moveAccountAgents fills report.allMoved, and the page removes only
  when every agent is on the new account (test: a partial move sends no removal).
- W3: an unrecorded removal still promised to stick: forget/remove return `sticks`, and the sentence says it will
  show again when the record could not be saved (test: a read-only data folder).
- W5: the target must be checked live as connected, not only accepted by Move.
- N: the spoken name follows "Moving N of M".
- W4, left: "never asks you to sign in to it" is about that account; the banner still asks for A Claude account
  when it was the only one, which is right.

## Review round 3 (Opus, blind): 1 blocker, 4 warnings, 5 nits
- BLOCKER: after a partial move the server re-check reads only launch files, which already name the new account,
  so a second Remove could clear the sign-in under a running session. The Claude DELETE route now refuses on the
  default while engine/accountmoving.js marks an agent moved off it as still running there
  (server.default-moving-10943.test.js; agentsStillRunningOnDefault).
- W1: one rule (hidesDefault) for list() and hiddenDefault(), so a hidden row always has its Show it line.
- W2: report.allMoved is tested on the real moveAccountAgents (web.account-bulkmove-6173.test.js; fails on the page
  before the report existed).
- W3: Show it is at the bottom of the accounts list, and the copy says so.
- W4: `sticks` is null when there was nothing to record, false only when the write failed.
- Nits: what moved is still said when the removal later fails; the confirm says running agents restart; a show
  that did not clear is a failure; the title no longer promises unconditionally.
- Nit 5, left on purpose: the DELETE route still accepts stopAgents on the default (stop, then clear the sign-in).
  That is #2684's shipped design, pinned by three tests in server.disconnect-stop-2570.test.js; the page no longer
  offers it. Overturning it is a separate card's call, not this one's.

## Review round 4 (Sonnet, blind): 0 blockers, 3 warnings
- W2: Connect on a removed default that a session wrote back took the already-signed-in shortcut and restored it
  with no sign-in. engine/connect.js start() now runs it as a re-auth: a real sign-in, finished only on a login it
  saw complete (the #1922 guard), never on the old credential that is still live. Test plus control in
  engine/connect.test.js.
- W3: triedMove is no longer reset by the catch: a move that did not clear the way is not offered again on that
  button (test).
- W1, left on purpose: engine/authprobe.js and engine/loginexpiry.js still read the default folder, but only for
  agents that run on it. Removal is refused while any agent does; an agent put there later runs on that folder,
  and its sign-in state is real. Muting those reads would leave a stale "signed out" on an agent that works.
- Nit, left: the record's `at` is for whoever reads the file by hand.

## Review round 5 (Opus, blind): 1 blocker, 4 warnings, 3 nits
- BLOCKER: while an account move runs, agents waiting their turn still run on the default sign-in, with launch files
  already naming the new account and no accountmoving note yet. The Claude DELETE route now also refuses on the
  default while accountmove.busy() (any move in flight).
- W1: route test for both refusals, through the real DELETE (server.default-removed-10943.test.js, second test): a
  running move, then a moved agent still on the default, each 400 with the sign-in kept, then a CONTROL 200. Fails
  (200) on the server before the refusals existed.
- W2: the window-closed rescue no longer finishes a removed-default re-auth on a moved expiry (the session that wrote
  it back may renew its own token); only the seen login counts there (owner.removedDefault). Not unit-tested: the
  rescue needs a pane death after an expiry move, which this suite drives only through #3326's keychain fakes.
- W3: an agent put on the main folder after the removal runs on the hidden account. GET /api/accounts names the
  agents that run on it in claudeDefaultHidden.agents, and the Show it line says so. The recovery sentence now says
  the folder's sign-in "was cleared with this removal" (true when written), not that it is not signed in.
- W4, left: where no session start is readable (no tmux session), a partial move writes no accountmoving note, so
  after a move has FINISHED partial the server cannot see an agent still running on the default; the page's
  allMoved gate covers the press that ran the move, and busy() covers the move while it runs. The residual is a
  person pressing Remove again after a partial move on such a computer.
- Nits: the review-4 connect test now waits for the sign-in prompt (not only "not connected"); a new test shows a
  removed-default re-auth finishing on the seen login and ending the removal; copy names a Kosmos sign-in as the
  other way back. Nit 2 (title promise when the record cannot be saved) left: the sentence after the press says it.

## Review round 6 (Sonnet, blind): 0 blockers, 3 warnings, 2 nits
- W1: the owner.removedDefault rescue guard now has a test that can fail on it (engine/connect.test.js, review 6):
  #3326's pane death after a moved expiry, on a removed default, goes stuck and keeps the removal; with the guard
  taken out it finishes connected (measured). #3326's own test is its control.
- W2: the Show it line is acctHiddenDefaultHtml, tested on the board's real cards (web.hidden-default-line-10943.test.js:
  nothing hidden, no agents, one agent, several with escaping).
- Nit 5: the agents on a hidden default come from the walk Settings already asks for (?agents=1), not a second walk
  per poll.
- Fixture discipline: the move test's LAST is the board's real cards (test-support/fleet), as the repo lint requires.
- W3, left: during a move with an incomplete agents walk the refusal names the walk, not the move; still refused.
- Nit 4, left: any move blocks removing the default, also one between two other accounts; the wait is short and
  the message says why.

## Review round 7 (Opus, blind): 0 blockers, 2 warnings, 1 nit
- W1: Connect after a plain removal (folder empty) ran as a fresh flow, so a Claude session writing the removed
  account back mid-flow finished it on the file with no login and ended the removal. start() now keys the re-auth on
  the removal RECORD (removedDefault), and the window-closed rescue accepts only a seen login for it (no
  dead-to-live, no moved expiry). Test: the written file alone leaves the flow waiting for its code and the removal
  in place; the code's seen login ends it. Fails on the code before this round.
- W2: a real sign-in on a removed default whose success screen was missed now ends stuck (the price of W1's guard).
  The stuck verdict says Claude is signed in but the account stays hidden, and to press Show it if they just signed
  in to it (asserted in the review 6 test). A sign-in to a DIFFERENT account needs no help: list() sees the new
  email and ends the removal itself.
- Nit: the Show it names include an agent whose launch file names the default folder by path. The Guide stays
  unnamed (the walk skips it, as everywhere in Settings' account rows).
