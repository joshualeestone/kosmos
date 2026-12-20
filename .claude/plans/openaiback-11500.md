# openaiback-11500: a signed-out OpenAI account its agents use has a row in AI Models and can be signed in to again

Card: kosmos#11500. Follows #11422 (the same for Claude, PR #11516).

## Problem
`codex logout` removes an OpenAI account's auth.json and leaves its folder, which its agents still name. Kosmos knew it
was signed out (#5948, `kosmos accounts`), but AI Models drew no row for it, and signing in again to that folder was
refused: reauth-in-place matches the new sign-in to the old identity, and there is none left. A new sign-in landed in
another folder, and the agents stayed on the empty one.

## Change
- `engine/openaiaccounts.js`: `startChatgptLogin({ reauthSignedOut })` passes `signedOut` to `reauthTarget`, which
  accepts a `.codex-*` folder under the home with no auth.json (not the main `.codex`, which has its own rules) and asks
  for no identity. The new ChatGPT sign-in is promoted into that folder when its identity can be read and the folder is
  still without auth.json at that moment; otherwise the folder is left as it is. A deleted folder is made again at its
  path first.
- `server.js`: `POST /api/accounts/openai/subscription/start` sets `reauthSignedOut` only for a folder the accounts walk
  (`unlistedAccountsNow`, the same one GET /api/accounts uses) shows as a signed-out OpenAI account an agent uses. Any
  other unknown folder still reaches `reauthTarget` without it and is refused as before.
- `web/index.html`: `acctSignedOutClaude` becomes `acctSignedOutRows` and takes OpenAI rows too (group "OpenAI"). The row's
  Sign in again opens the ChatGPT sign-in for that folder (`data-openai-reauth`, `openAcctReauthOpenai(..., gone)`). The
  box says Kosmos cannot check it is the same account, and says nothing about a restart, because whether a running Codex
  picks up the new auth.json without one is not measured.

## Decided
- **No move on the OpenAI row.** The card asks for "Sign in again and Move, as the Claude row does", but AI Models has no
  move for any OpenAI account (the bulk move there is Claude only); a single OpenAI agent moves from its own page.
  Building a bulk move for Codex is its own change. Rejected: drawing the Claude move for an OpenAI row, which its route
  would not handle.
- **Any ChatGPT identity is accepted into the signed-out folder**, as #11422 accepts any Claude sign-in: there is nothing
  to match against, and the box says so. Rejected: asking for the address first, which Kosmos could not check either.
- **A sign-in as an account already in another folder is refused**, so the same account is never listed twice (#1492).
  The person signs in with another account, or moves the agents from their own page.
- **A codex folder the OpenAI list never looks in** (outside the home, or not named `.codex-*`) reads unlisted, not
  signed out, as #11422 does for Claude: signing in there could not bring it back. A signed-out OpenAI row says to sign
  in again in AI Models, and the agent page names the signed-out account rather than saying it could not read the list.
- **The group heading was already unified by #11422**: a signed-out row counts under "need attention", as Gemini and Grok
  lapsed rows do. The OpenAI row inherits it; the browser check asserts it.

## Weakest part
- The new sign-in goes into the folder with a hard link, which refuses an auth.json already there; a rename would
  replace it. Until the staging copy is removed a moment later, both folders hold it, as they already do from the time
  Codex writes it to when Kosmos moves it.
- A deleted folder is made again only at the moment the sign-in goes in, and taken away again if it then cannot.
- A disk without hard links (some network or FAT homes) takes an exclusive copy instead, which also refuses an existing
  file but is not one atomic step. Tested with a link that fails, not on such a disk.
- Not seen with a real ChatGPT account or on Windows. The engine test fakes Codex with a bash script, which Windows
  skips, as the #2584 tests do.

## Done when
- The row is drawn, with Sign in again, and the sign-in goes to that folder (docs/browser-checks/render-openaiback-11500.js).
- The new sign-in lands in the same folder (engine/openaiaccounts.signedout-reauth-11500.test.js).
- The route offers this only for a folder the walk shows signed out (server.openaiback-11500.test.js).
