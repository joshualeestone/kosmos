# kosmos#9796: a Gemini sign-in that worked looked as if it failed

Josh, 2026-12-03 08:0x: he connected Gemini through Kosmos+ and thought it failed. It worked (Antigravity answered a
real request on the mini at 08:08). Four things made it look failed.

## What was wrong, and the fix for each

1. **The row read a grey "Signed in".** server.js built the Gemini subscription row with a hard-coded
   `signed_in_unverified`, although the only thing that writes the record behind it is `agystatus.check()`, which IS a
   real request (agy answers one short prompt). Fix: `agystatus.connectionFor(last, now)`, pure: green (`working`,
   `observedFrom: 'check'`, how long ago) while the record is at most 3 days old (Meta Muse's window); after that the
   muted "Signed in" it always had, with when it last answered in the tooltip. NOT Muse's amber "Not confirmed since"
   (review 1): only a check renews this record, an agent's finished turn does not, so amber would nag a person whose
   Gemini agents work every day, and the home box would count it as a sign-in that "may need signing in again". The
   page row and the phone's pill draw the two states. `kosmos accounts` already words them.
2. **"Sign in again" was the only way to turn it green, and it looped.** The row gains **Check now**: one real request
   through the existing `POST /api/antigravity/check`. A settled answer (yes, or Antigravity gone) repaints the row
   and is said in the panel's status line, with focus kept on the row; no answer says "Could not confirm" on the
   button and in the status line and changes nothing. While it runs, the list's follow-up reads wait (acctListBusy).
3. **The connected card's only button was Close.** `acctShowSuccess` takes an optional next step. Gemini's is the
   primary button **Make a Gemini agent** (focused), beside **Done**; it records Gemini on the subscription as the
   provider the New agent form opens on, closes the dialog and opens the form through createEnter, so a form the
   person left to come and sign in (kosmos#8040) comes back as they left it. Other providers' successes are
   unchanged (one Close button).
4. **The checks said only "Checking Antigravity on this computer...".** The check that confirms a finished sign-in
   now says what it is, how long it can take (agystatus allows agy 30 s, then ends it at 40 s) and that nothing is
   needed meanwhile. The first check, before any sign-in, has its own words (it looks for an install and a sign-in;
   it confirms nothing yet). Both show the page's progress mark while Kosmos works, none while the step waits on the
   person.
5. **On the mini, after signing in through Kosmos+, the New agent form told him to go and sign in.** That hint was
   gated on `FR_AGY_READY`, a variable only the page that ran the sign-in sets. `agySignedInNow()` also asks the
   board's own account lists (the Gemini subscription row), which every page has.

## Added in review 2

- **A check that cannot confirm takes the green away.** A signed-out Antigravity never answers a plain no (the check
  maps it to "could not confirm"), so `remember()` now notes an unconfirmed check beside the last yes
  (`unconfirmedAt`) and `connectionFor` stops calling the row green while that note is the newer. The next yes
  clears it. Check now repaints after every answer and writes its result on the row's button as it is after the
  repaint.
- Check now's "gone" sentence says Antigravity is not on this computer (the only settled no there is).
- First run's Gemini row and its Next ask `agySignedInNow(list)` too, so a reloaded first run still shows it connected.
- A kept New agent form comes back on Gemini when Make a Gemini agent is pressed, whatever it was left on.
- `kosmos accounts` words a days-old Gemini confirmation as "signed in when Kosmos last checked, on <date>".
- A clock stepped back a few minutes does not turn a just-confirmed row grey.
- Review 3: after a check that could not confirm, the grey row's tooltip and `kosmos accounts` say that first
  (`lastCheckUnconfirmedAt`); the record is written by rename, so a list read never finds it half written.
- Review 4: a days-old row whose check just failed carries the note too; the note is never dated before the yes
  it doubts; first run calls Gemini ready only for a row Kosmos has seen answer (green), and no hint or first-run
  row counts a row whose last check failed; Check now repaints in place (no placeholder over the whole list).
- Review 5: a check that does not say yes clears the page's own "signed in here" note; the green tooltip says
  "was working then"; the usage line offers Check now before Sign in again; Check now's name for a screen reader
  holds its visible words; "not offered here" is not worded as a removal. Left: the home box still counts a
  Gemini row whose last check failed among the connected ones (its rule is pinned to #8159's field). A repaint that has to wait (another row is mid-action) shows the new state when
  it runs, a few seconds on.
- Review 6: the check in flight belongs to the page, so a Check now button rebuilt by another repaint shows
  "Checking" and refuses a press; a request that never reached the board does not clear the page's note.
- Review 7: the Check now request gives up after 75 s, so a held request cannot leave the button dead; Remove
  clears the page's note too; Make a Gemini agent refreshes the menu entry first, for an Antigravity installed in
  the same visit.
- Review 8 (the round cap): the wait for Check now's repaint is bounded at 15 s; the start of a check is said in
  the status line. Left: when a newer repaint overtakes Check now's own, the result is written on a button that
  repaint then replaces (the status line still says it); a Sign in again that is abandoned on a green row leaves
  it grey until the next Check now, since its own checks could not confirm it.
- Known and left: pressing Remove while a Check now is out can bring the row back if the check then says yes; a
  page left open keeps the "confirmed N ago" words it was painted with until its next repaint (Muse's row is the
  same); Make a Gemini agent leaves Gemini as the remembered provider for the next new agent.
- Deferred: the phone's New agent picker always shows its "If Antigravity is not signed in yet" hint (it is worded
  as a condition, and the phone does not read the account list there); the Windows check lists models rather than
  sending a prompt, so "one short request" overstates its cost there (Windows Antigravity is behind its own switch).

## Grok and Meta Muse (the card asks for the same check)

- Grok subscription: green after sign-in already (the free live check, #3997). Measured 08:2x on this computer:
  `kosmos accounts` says "signed in" for the Grok subscription and "signed in by Kosmos's record, not yet confirmed
  by a real request" for Gemini, which is this bug.
- Meta Muse: green after its own sign-in already (#4569, `musestatus.connectionFor`). Measured by Splinter after
  Josh signed Meta in at 08:23: `kosmos accounts` says "signed in" for the Meta account.

## Decisions (mine; Josh can override)

- **The window is 3 days**, Muse's. Rejected: green for ever (a sign-in that died later would read green), and a
  shorter window (the row would lose its green between uses for no new information).
- **Known limit, deferred:** the New agent form's hint is painted before the accounts read lands on a first open, so
  it can still show once to a signed-in person until the form repaints (review 1, N6).
- **Weakest premise:** a green row means "a real request answered at that time", not "it works now". Antigravity can
  be signed out outside Kosmos inside the 3 days and the row stays green until a check or a failing agent. Muse's row
  has the same limit; an agent run that is refused does not yet turn this row red (Muse's does). That would be the
  next slice if it bites.
- **Check now costs one short request on the person's Google subscription**, so nothing runs it by itself; the button's
  tooltip says so. Rejected: checking on every Settings open (spends quota and takes up to 40 s).
- **What would change my mind:** Josh wanting no green without a check in the last minutes (then: check on Settings
  open and accept the cost), or wanting the next step on every provider's success card (the hook is there:
  `acctShowSuccess(label, box, { label, go })`).

## Tests

engine/agystatus.test.js (the three states and the edges), server.agyusage-6176.test.js (the row over HTTP, fresh and
four days old), web.agy-row-3998.test.js (the pill's three states, Check now's handler, the board-wide readiness),
web.agy-on-3568.test.js (the confirming words and progress mark, the next step handed to the card),
web.connect-success-1656.test.js (the next-step button and its clearing), web.models-ios-parity-8959.test.js with
ios/LogicTests/models (page and phone draw the same pill), docs/browser-checks/render-settings-agy-3874.js (a real
browser: the card, the button's press, the progress mark, the row).
