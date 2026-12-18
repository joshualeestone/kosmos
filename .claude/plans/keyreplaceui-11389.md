# kosmos#11389 slice 2b: Settings > AI Models draws a lapsed Gemini or Grok key account, with Replace key

**Posture:** production

## Problem
`kosmos accounts` and the board tell the person "To fix it, add the key or sign in again in Settings > AI Models" for
a Gemini or Grok account an agent uses whose key is gone, but Settings did not draw that account at all: the board
sends it apart (`unlistedAccounts`, #5948) so no picker offers it. Slice 2a (#11462) added the route that puts a new
key on an existing account (`POST /api/accounts/{gemini,grok}/key { dir, key }`) and the CLI verb; this slice is the
button.

## Stacked on
Slice 2a, branch keyreplace-11389 (PR #11462). This branch opens as a PR only after #11462 merges and it is rebased
onto main.

## Change (web/index.html only, plus a browser check)
- `acctLapsedRows(unlisted)`: the Gemini (`google`) and Grok (`xai`) rows of `unlistedAccounts`, marked `lapsed`.
  They are DRAWN only: `paintAccounts` passes `list.concat(lapsed)` to `accountGroupsHtml` and nothing else, so the
  pickers, auto-balance, the five-hour lines and `accountsRead` never see them.
- `acctLapsedRowHtml(a)`: the row in its provider's group (the board's providerName 'Gemini'/'Grok' matches the listed
  rows', so they share one group and its count). Name, "API key account", who uses it, and a pill: "Key missing" (badge
  signed_out) or "Could not be checked". The board's "To fix it ... in Settings > AI Models" tail is dropped: this is
  that place. A folder Kosmos could not read (or could not look in) gets no button and no "API key account" claim (it
  may hold a Grok sign-in, which the route refuses anyway); its reason shows as a visible line.
- Replace key opens a password field (hidden until pressed) with Save key; Enter saves. An empty field sends nothing.
  The POST body is exactly `{ dir, key }`. A refusal shows the board's sentence and keeps the field; a save empties the
  field, repaints, and puts the board's sentence (platform-specific: next turn on Windows, restart elsewhere) on the
  list's status line, plus "not yet known to work" when the provider did not confirm the key.
- `acctListBusy` counts an open Replace key panel as busy, so a background follow-up read cannot wipe a half-typed key.
- CSS: `.acct-replace` (the page's global `[hidden]` rule keeps it hidden until pressed).

## Not in this slice
- Lapsed Codex (OpenAI) sign-ins: not keys; drawing them with Sign in again is a separate change.
- A lapsed account that IS the default: unlistedAccounts never includes the default folder (signedOutRows skips it).

## Tests
- `docs/browser-checks/render-account-replacekey-11389.js`: a real board, GET /api/accounts and the key POST answered
  by the check. 16 assertions incl. a CONTROL (no lapsed accounts, no Replace key row). Run against slice 2a's page
  (no UI) it FAILS (no lapsed row ever draws), so the check can fail.
