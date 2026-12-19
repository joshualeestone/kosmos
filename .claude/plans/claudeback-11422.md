# claudeback-11422: a signed-out Claude account its agents use can be signed in to again

Card: #11422 (wording agreed there). Built on keyfirst-11421 (#11421), slotinuse-11414 (#11414) and #11419.

## Problem
Signing out removes a Claude account's details, so it left every list. Its agent's page still says "choose Sign in
again", which opened AI Models with nothing there for that account, and the board refused a sign-in to its folder.

## Change
- `engine/signedoutaccounts.js` covers Claude: a `.claude-*` folder an agent names, with no account in `.claude.json` and
  no stored key. A file it cannot read, or a folder Kosmos does not look in, is "could not be checked", never signed out.
  Vendor accounts run through Claude Code are left out.
- `unlistedAccountsNow` (server.js): the walk, moved out of `GET /api/accounts` so the sign-in route asks the same
  question. `POST /api/connect/start` accepts such a folder; any other unknown folder is refused as before.
- The page draws the row (Signed out, who needs it, Sign in again, Move), the box's own words, and "(signed out)" in the
  agent's account menu. The account is never offered as a place to move an agent to.

## Also changes
- `kosmos accounts` lists the account too, and says when a Claude agent's account could not be checked.
- Claude is now one of the providers the account walk counts: a Claude agent whose launch file cannot be read makes `kosmos accounts` say it could not check every account, as an OpenAI, Gemini or Grok agent already did. This is deliberate (`server.signedout-accounts-5948.test.js` says so), not a regression.

## Not in this card
- OpenAI, Gemini and Grok rows in Settings: one follow-up card after #11414.
- The main account (`~/.claude`): it has its own rules (#10943).
- An unlisted Claude folder that is not signed out (outside the home, a `.claude.json` that cannot be read, a folder that could not be looked in): `kosmos accounts` reports it, but Settings and the agent page draw only signed-out rows, because only those can be signed in to again. Drawing the others is for the follow-up card above.

## "No restart needed"
Checked with Claude Code 2.1.351, a pretend API and made-up sign-ins: the running agent used the new sign-in in all 13 cases.
On a test board, a message held while the agent was signed out was delivered 81 and 85 seconds after the sign-in.
- If the agent failed only seconds before the sign-in, its next message can fail once more (after 15 seconds it worked).
- The message that failed is not tried again.
- Two neighbours have their own cards: the agent's card keeps saying its sign-in is broken (#11433), and a held message does
  not arrive where Claude Code draws its own cursor (#11430).

## Weakest part
Not seen with a real Claude account, nor on Windows. The tests stop at "the sign-in starts in the account's own folder".
On Windows, a folder whose link to the shared history is gone is set up by `accounts.prepareDir`, which makes that link with a plain symlink (older code). Without symlink rights that fails, and the route then refuses the sign-in rather than bring the agents back with no history; the three test arms that set a folder up skip on Windows for that reason.

- Rebased on main 12-17 after #9760; one conflict in `paintAccountPicker` (web/index.html), resolved by hand by keeping both
  sides (they are adjacent and independent), then re-read by one blind reader (Opus 5.5). From that read: the agent page
  now names Sign in again first for a signed-out Claude folder (it named only Move, the bigger step); and a known gap: the
  move line under AI Settings stays the stock "takes everything it has done with it", which is false if that folder's
  `projects` is no longer linked to the shared history. Nothing here checks the link on the folder being left.

## Done when
- The agent's Sign in again leads to a row with a working Sign in again (docs/browser-checks/render-claudeback-11422.js).
- The sign-in starts in the same folder (server.claudeback-11422.test.js).
- The row is gone when the account is signed in or no agent uses it.
