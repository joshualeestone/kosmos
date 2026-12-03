# kosmos#9796: a Gemini sign-in that worked looked as if it failed

Josh, 2026-12-03 08:0x: he connected Gemini through Kosmos+ and thought it failed. It worked (Antigravity answered a
real request on the mini at 08:08). Four things made it look failed.

## What was wrong, and the fix for each

1. **The row read a grey "Signed in".** server.js built the Gemini subscription row with a hard-coded
   `signed_in_unverified`, although the only thing that writes the record behind it is `agystatus.check()`, which IS a
   real request (agy answers one short prompt). Fix: `agystatus.connectionFor(last, now)`, pure, as Meta Muse's
   `musestatus.connectionFor`: green (`working`, `observedFrom: 'check'`, how long ago) while the record is at most
   3 days old; `signed_in_unverified` with `notConfirmedSince` after that; the muted "Signed in" only for a record with
   no date. The page row and the phone's pill draw the three states. `kosmos accounts` already words them.
2. **"Sign in again" was the only way to turn it green, and it looped.** The row gains **Check now**: one real request
   through the existing `POST /api/antigravity/check`. A yes repaints the row; anything else says "Could not confirm"
   on the button and changes nothing (the check never guesses a signed-out verdict).
3. **The connected card's only button was Close.** `acctShowSuccess` takes an optional next step. Gemini's is the
   primary button **Make a Gemini agent** (focused), beside **Done**; it records Gemini on the subscription as the
   provider the New agent form opens on, closes the dialog and opens the form. Other providers' successes are
   unchanged (one Close button).
4. **The check after the sign-in said only "Checking Antigravity on this computer...".** It now says what it is, how
   long it can take (agystatus allows agy 30 s, then ends it at 40 s) and that nothing is needed meanwhile, with the
   page's progress mark while Kosmos works and no mark while the step waits on the person.
5. **On the mini, after signing in through Kosmos+, the New agent form told him to go and sign in.** That hint was
   gated on `FR_AGY_READY`, a variable only the page that ran the sign-in sets. `agySignedInNow()` also asks the
   board's own account lists (the Gemini subscription row), which every page has.

## Grok and Meta Muse (the card asks for the same check)

- Grok subscription: green after sign-in already (the free live check, #3997). Measured 08:2x on this computer:
  `kosmos accounts` says "signed in" for the Grok subscription and "signed in by Kosmos's record, not yet confirmed
  by a real request" for Gemini, which is this bug.
- Meta Muse: green after its own sign-in already (#4569, `musestatus.connectionFor`). Not measured live: no Muse
  sign-in on this computer yet.

## Decisions (mine; Josh can override)

- **The window is 3 days**, Muse's. Rejected: green for ever (a sign-in that died later would read green), and a
  shorter window (the row would go amber between uses for no new information).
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
