# kosmos#11389 slice 2b: Settings > AI Models draws a lapsed Gemini or Grok account, with Add a new key

(The button was "Replace key" until review round 1; the sections below keep the words each round used.)

**Posture:** production

## Problem
`kosmos accounts` and the board tell the person "To fix it, add the key or sign in again in Settings > AI Models" for
a Gemini or Grok account an agent uses whose key is gone, but Settings did not draw that account at all: the board
sends it apart (`unlistedAccounts`, #5948) so no picker offers it. Slice 2a (#11462) added the route that puts a new
key on an existing account (`POST /api/accounts/{gemini,grok}/key { dir, key }`) and the CLI verb; this slice is the
button.

## Stacked on
Slice 2a, PR #11462, MERGED 2026-12-18 (c268e368ef). This branch was rebased onto origin/main after it merged (commit
subjects and Browser-check-surface trailers compared before and after).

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

## Review round 1 (0 BLOCKER, 6 WARNING, 1 CONVENTION, 6 NIT; all acted on)
- A refusal is shown as a sentence (`acctReplaceSentence`: #1199's asSentence, except a clause opening on a brand
  like "xAI" keeps its spelling); a refusal that lands after the row was repainted goes to the list's status line.
- After a save or a moved-away refusal the status line is scrolled to and the list focused (the #2264-era rule);
  after an in-row refusal focus returns to the field. Every write to #set-accounts-msg cancels the pending write first.
- A lapsed Grok row may have been a sign-in: it says "Grok account" and "Sign-in or key missing", and the button is
  "Add a new key" (the route lets a key take over a folder with nothing left in it, decided in slice 2a). A Gemini row
  can only have been a key, so it keeps "API key account" and "Key missing".
- `acctListBusy` holds the list only for a typed key or a save in flight, not for an open empty panel (which would
  hold up the follow-up reads and five-hour lines). It stays ONE line: web.agy-row-3998 lifts its first line.
- NITs: Enter during a save sends nothing more; aria-expanded/aria-controls from the start; field and panel ids by
  index (two folders can share a basename); the agent is named once (the board's ", and X uses it" tail is cut);
  a disabled Save looks disabled; autocomplete="new-password".
- The browser check now uses the route's real lowercase refusals, has a replaceable Gemini row (Enter, the Gemini
  route, the unconfirmed sentence), checks the field it typed in is emptied by the save itself, and checks a typed key
  survives a background follow-up read. Mutations confirmed: removing the field clear fails it; removing the busy
  rule fails it; bypassing the sentence helper fails it.

## Review round 2 (0 BLOCKER, 4 WARNING, 0 CONVENTION, 6 NIT)
- The board now sends the bare reason: engine/signedoutaccounts connectionOf adds `connection.reason` (no "who uses
  it", no "To fix it ... Settings"); `because` is unchanged for kosmos accounts. The page draws `reason` as given and
  no longer takes the sentence apart with regexes (an agent named "Dr. Ada" broke that). Engine test added.
- A row Kosmos is unsure about (a shared key standing in, a shared key or default folder it could not read, a folder
  it could not read) shows its reason on a VISIBLE line; a shared key that stands in reads "Shared key in use", not
  "Could not be checked". Such a row can still take its own key.
- An open panel survives a background read: the open folders are remembered (ACCT_REPLACE_OPEN) and reopened, and the
  field and Save carry the folder as their data-* value, so the list's focus restore lands on that row's field.
- Fixed NITs: the repaint after a save is outside the save's try (a repaint failure is not a failed save); closing a
  panel empties its field; an empty reason adds no empty title or "()" for a screen reader; the browser check asserts
  the key is not in the page's HTML, a refusal after a repaint, and the open-panel case.
- The browser check's lapsed rows are now BUILT by the engine's own signedOutRows from stub jobs (five shapes incl. a
  shared-key row), not hand-written. Mutations confirmed it fails without: the field clear, the busy rule, the panel
  reopen, the status-line refusal.
- Outside the diff, from this review: the route's 409 told a Settings user to "look at kosmos accounts"; it now says
  "look at the account again, then try once more" (both CLIs and Settings).
- Not changed: a later full repaint can clear the status line's "new key is saved" (low; every account action shares
  that line); lapsed rows are not passed to accountQualifiers (it is built for listed rows' shapes, and a lapsed row's
  tag already says "Grok account" / "API key account").

## Review round 3 (0 BLOCKER, 2 WARNING, 0 CONVENTION, 8 NIT)
- A lapsed folder that is itself gone got a button the route always refuses. signedOutRows now looks at the folder of
  a signed-out row (new optional `folderIsThere`, a real look by default; a failed look is unsure, never "gone") and
  sets `folderGone`; its `reason` says it needs adding again, and the page draws no button. `because` (what kosmos
  accounts prints) is unchanged. A Gemini row's `reason` says "key", not "sign-in or key".
- The browser check now has the board stop listing a folder after its save (the row leaves), asserts a row still
  drawn after a save is drawn closed, and asserts a repaint during a save draws the row closed.
- NITs fixed: Save stays off after a success until the repaint (no second POST to a fixed account); a repaint during a
  save draws the row closed, and an in-row refusal reopens it; a detached field drops its key before the sentence
  moves to the list's line; the open-panel memory is pruned to the rows lapsed now; Escape closes a panel (and drops
  its key), back to its button; the group head counts working accounts and says how many need attention; the
  why-line's spacing; the check's weak "key in outerHTML" test is gone (a typed value is not serialized).
- Not changed: the route's "install it from Settings > AI Models first" and "add the account again in Settings > AI
  Models": the command-line verb shows the same words and needs the place; on the page they are true (it is that
  page). lapsed rows stay out of accountQualifiers (built for listed rows' shapes; a lapsed tag already names its kind).
- Mutations (work\t5955live\rk-mutate.js) each fail the check: noclear, noreopen, nomovedsay, nobusy, nogone,
  nosaveclose.

## Review round 4 (0 BLOCKER, 2 WARNING, 3 CONVENTION, 5 NIT)
- CONVENTION (CI would have gone red): the new check is in docs/browser-checks/README.md, has its SITE_COUNTS line in
  browser-checks-reason-grep.test.js, and its route handler runs inside a try (#6022 teardown guard).
- The list's status line moves focus (and scrolls) only when focus is on the page itself or still in the list: a
  person who moved to another field while a save was out keeps their place. Tested (a held save, focus moved away).
- The open-panel memory is pruned only by the read that paints (acctReplacePrune, just before the list is drawn), so a
  superseded or busy read cannot close a panel under the person.
- The brand branch of acctReplaceSentence goes through cloudWords, as asSentence does.
- Not changed: the 409's "look at the account again" (the command line shows it too; still true there, and kosmos
  accounts is the command a person who typed kosmos accounts key already knows); one more stat per signed-out row on
  GET /api/accounts (cheap; the same folder already gets existsSync calls); folderGone/reason end to end through
  server.js (the route passes signedOutRows' rows through unchanged; the engine test covers the fields).
- On this box six browser-checks-pr-select replay tests fail identically on the base without this change (box only).
- Mutations: nofocusguard added; all seven (noclear, noreopen, nomovedsay, nobusy, nogone, nosaveclose,
  nofocusguard) fail the check.

## Review round 5 (1 BLOCKER, 1 WARNING, 0 CONVENTION, 7 NIT)
- BLOCKER (CI red, and the check would never run): render-account-replacekey-11389 is now in
  docs/browser-checks/gated.txt, so tools/browser-checks.sh runs it (tools.browser-checks-wired passes).
- WARNING: the folder is looked at for every row Kosmos could look in, not only signed-out ones, so a folder that is
  gone behind a shared key gets no button either (it keeps its "Shared key in use" words: the shared key still stands
  in). Engine test with a control; the browser check has that row; a mutation back to signed-out-only fails the test.
- NITs fixed: folderThere uses lstat and a linked folder is unsure, never gone (the route refuses a link); on success
  the sentence is said once (the list's line), not also in the row's status paragraph; the check's header no longer
  claims an HTML scan; the default-unsure row has a plainer reason (its kosmos accounts words are unchanged).
- Not changed, with reasons: a typed key holds the list still with no time limit (a half-typed key is the person's
  work; losing it is worse than a stale "checking" line, which any repaint clears); the open-panel memory is not
  cleared when Settings is left (the panel reopens empty and closed panels stay closed; harmless); the check runs
  Chromium only (this box has no WebKit to prove a WebKit arm; the Mac CI browser job runs the check).

## Review round 6 (0 BLOCKER, 2 WARNING, 1 CONVENTION, 6 NIT)
- The Add a new key toggle does nothing while a save is out (Escape already waited), so a refusal can never land in a
  hidden panel. Tested (the toggle pressed mid-save); a mutation without the lock fails the check.
- Only the route's own refusal is shown in its words. A request that fails in transit (board restarted, connection
  dropped) says "We could not tell whether the key was saved ... Look at the account again", never the browser's text
  and never "nothing was changed" (the key may have been saved). Tested (the answer aborted); mutation fails it.
- CONVENTION: the Browser-check-surface trailers are on the head commit too, so a squash that keeps only the newest
  message still carries them (the #10048 failure).
- A folder that is gone behind a shared key says so in its reason ("... its own folder is no longer on this computer,
  so it needs adding again to have a key of its own"); kosmos accounts' words are unchanged.
- Not changed, with reasons: WebKit arm (no WebKit on this box to prove it; the Mac browser-checks job runs the
  check); accountQualifiers without lapsed rows (a lapsed row's tag names its kind and who uses it, which tells two
  same-named rows apart); kosmos accounts' "To fix it ... Settings" tail for a folder-gone row (its because is shared
  with the CLI and #5948's tests; Settings says "needs adding again" for that row); the 409 wording on the CLI (true
  there too); a person-started repaint drops a half-typed key (as every other row's controls do; dropping a key is
  the safe direction).

## Design read (Mona, for Splinter, on 801a5789a5), under Josh's ruling of 12-17 10:21 ("absolute simplification")
Five changes, all made:
1. A lapsed row a shared key keeps working (`working`: shared key, readable, folder there) counts as a working account,
   and shows only its name, who uses it and a grey "Shared key in use": no line, no button.
2. A folder that is gone behind a shared key: red "Needs adding again", one line "Its folder is gone. A shared key keeps
   it working for now." (engine `reason`), no button. My own design shots had caught the red "Shared key in use" pill.
3. A folder Kosmos could not read: grey "Could not be checked", one line "Kosmos could not check this one.", nothing to
   press.
4. Save key is the page's primary button (`btn uprime`, as Add in the Add a provider sheet); Add a new key stays a link.
5. The subtitle is who uses it ("Ada uses it.", "Dee and Eli use it.", "Ada, Bea, Cal and 2 more use it."); the kind is
   in the group head.
The browser check asserts each; the page from before these changes fails it on each; all nine earlier mutations still
fail it.

## Review round 8 (0 BLOCKER, 4 WARNING, 1 CONVENTION, 8 NIT): the fleet cap
Fixed after the round (not reviewed by a further round): a folder Kosmos could not look in counts as an account, not
"needs attention", and shows only "Could not be checked" (its second line said the same); a folder that is gone always
reads "Needs adding again" whatever else is true; a missing key Kosmos is unsure about (default folder, unreadable shared
key) is red "Key missing" with its reason and the button, never a grey pill over a missing key; the surface trailers are
on the head commit again; Enter that ends an IME composition is not a save. The check has a row for the unsure case and
fails on the round-8 page for each of these.
Left on #11389 as follow-ups: two rows with the same name (a lapsed one and a re-added one) are not told apart now that
the subtitle has no kind; a WebKit arm for the check; the page words who-uses-it differently from kosmos accounts;
the signed-out reason in a title as well as for a screen reader; a superseding repaint can clear the saved line; a
person-started repaint drops a half-typed key; the 409 and folder-gone route words on the command line.

## Not in this slice
- Lapsed Codex (OpenAI) sign-ins: not keys; drawing them with Sign in again is a separate change.
- A lapsed account that IS the default: unlistedAccounts never includes the default folder (signedOutRows skips it).

## Tests
- `docs/browser-checks/render-account-replacekey-11389.js`: a real board, GET /api/accounts and the key POST answered
  by the check. 16 assertions incl. a CONTROL (no lapsed accounts, no Replace key row). Run against slice 2a's page
  (no UI) it FAILS (no lapsed row ever draws), so the check can fail.
