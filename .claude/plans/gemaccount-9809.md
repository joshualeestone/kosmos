# kosmos#9809: Gemini says which Google account it is signed in as, and offers a different one

Josh, 2026-12-03: he pressed connect for Gemini, Google never asked him for an account, and he could not tell which
account had been used or how to choose another. Antigravity (agy) had been signed in on the computer for weeks.

Stacked on gemconfirm-9796 (PR #9808). The PR for this branch opens after #9808 merges, rebased onto main.

## What is built

1. **The row names the account.** `engine/agyaccount.js` reads the address from what agy itself leaves readable: its
   fallback token file when present, else its own log's "OAuth: authenticated successfully as <address>" line (the
   newest few logs, newest first). Never the keychain (that can raise a password dialog) and never the Gemini CLI's
   accounts file (another tool's sign-in). Nothing readable shows no address. A test process reads nothing real.
   The board puts it on the Gemini subscription row's `email`, which the page row and the phone row already print.
2. **The connected box says when Google never asked.** A yes on the step's first check means this computer was
   already signed in; the box says so, names the account, and says where the choice of account is. First run's
   "is ready" box names the account too.
3. **Use a different account.** A button on the Gemini row. Two presses: the first arms it and shows, in words on
   the page that name the account, what the second does; the second opens the sign-in step, which starts at
   `POST /api/antigravity/signin/switch`. `agysignin.start({ switchAccount: true })` types `/logout` on agy's ready
   screen, presses Enter only on a frame that draws agy's own suggestion for it as the chosen line, never asks agy
   about the account being left, forgets the sign-in Kosmos held, and from agy's menu on is the usual sign-in.
4. **Gemini usage for a keychain sign-in.** `engine/agyusage.js` started a usage reading only when agy's token file
   existed. That file is agy's fallback, absent when the sign-in is in the keychain, so such a sign-in never showed
   usage. agy's newest log naming the account its newest run signed in as now counts too (one log only).

## Measured, 2026-12-03, on an isolated copy of agy 1.5.23

The copy ran with a throwaway HOME, `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1`, and a sandbox profile that forbids
running `/usr/bin/security` and denies the mach lookups a direct Security call needs. Controls on the profile: an
existing keychain item is found outside it (rc 0), is not findable with the mach denials alone (rc 44), and the
tool cannot start under the full profile. The fleet's own sign-in was read by the board's Check now before (yes,
09:59 CST) and after (yes, 10:01 CST). No dialog appeared.

- `/logout` shows one suggestion line, "> /logout  Log out". **Enter signs out at once, with no confirmation**, the
  token file is deleted, and agy draws "Select login method". So the confirmation is Kosmos's own, on the row.
- agy's log writes "authenticated via keyring" even when the token came from the file, so that line does not show
  where a sign-in is kept.
- agy reaches the keychain on a Mac by running `/usr/bin/security`.

## Not proven, and said so on the card

- **The real sign-out of a person's own Google account has never been run**, by a test or by an agent. The
  computer's own sign-in is Josh's account and only he can sign back in. The flow is proven against a planted fake
  agy that draws the measured screens (`test-support/fake-agy-signin.sh`, flows `switch` and
  `switch-no-suggestion`), through a real tmux.
- What `/logout` does to a sign-in kept in the keychain (the isolated copy used file storage by construction).
- Whether `/logout` also signs the account out on Google's side.
- Whether agy writes a second "authenticated successfully as" line into a running session's log when a person
  signs in again inside it. The code no longer depends on it (review 7).
- agy's real ready frame while the suggestion line is drawn (the isolated copy had no quota line, because its
  made-up token could not pass Google's eligibility check). The driver accepts either the ready line or the
  suggestion line once the command is typed, so it does not depend on the two being drawn together.

## Calls made

- **No date ("since when").** The token's issue time exists only in the fallback file and may move when agy
  refreshes it. A date would be a guess. Rejected: showing the token's `iat`.
- **The success card points at the row; it carries no switch button of its own.** The switch needs a two-press
  confirmation with a written warning, and the card has one action slot. Weakest premise: a person reading the card
  has to close it and find the row. What would change it: Josh wanting the button on the card.
- **The phone row is unchanged.** It already prints the row's `email` (fixture "agy with email"). The phone offers
  no sign-in actions for this row; those stay on the computer's board.
- **Forget the sign-in when Enter goes on `/logout`, and again when the menu follows the ready screen.** After the
  sign-out agy is signed out whatever happens next, so the row must not keep saying "Signed in".

## Added in review 1

- **No path asks agy about the account being left.** Besides the ready screen, three paths could still end a switch
  "done" as the earlier account: an unknown frame after the trust question, an unknown frame in the shown window,
  and agy closing in the shown window. One guard (`leaving()`) now covers all asks; a closed agy ends "failed".
- **The code screen, or a ready screen naming another account, also counts as signed out**, for a look that missed
  the menu. The same account signed in again in the shown window, with no menu or code screen caught, cannot be
  told apart and waits out the window's own limit.
- **The trust step is kept** through the sign-out, so trust words left above the ready line never get an Enter.
- **Logs are ordered by when the run started** (the stamp in agy's log name; all 43 logs on the mini have it), not
  by when they were last written, and a long run's later sign-in line is read from the end of its log. Otherwise
  the row could name the account just left.
- **The two presses must be two decisions:** the second counts only 700 ms after the first, never as the second
  click of a double-click, and a held Enter or Space does not repeat.
- The page clears its own "signed in here" note only once the board has started the switch; the switch flag is set
  only for a start that runs; the list behind the dialog is painted again once the sign-out is over.
- Known and left: the usage gate cannot see a sign-out (agy writes none to its log), so one usage run can start on
  a signed-out agy; it fails and the existing stop holds. Said in the code.

## Added in review 2

- A hidden switch shown as stuck only because agy's first screens were slow carries on once the ready screen is
  here. A stuck state of the sign-out's own stays.
- **Not on Windows.** Its sign-in is another flow with no sign-out step, so the row does not draw the button there.
  Switching accounts on Windows is not built.
- In the shown window, a sign-out the person did there leaves the panel saying to finish it there.
- A log line cut where a stretch of the log ends is dropped, never shown as a shorter address.
- The gap between the two presses is time alone (a steady clicker's click count no longer refuses them); the
  warning's words are written into its status line when armed, so a screen reader hears them.
- A sign-out key that certainly did not go is sent again; an Enter that may have gone is not pressed twice, and
  the earlier sign-in is forgotten for it. Stop during the sign-out repaints the list.

## Added in review 3

- **The switch address is behind the remote second step**, like the plain sign-in's (`REMOTE_STEP_UP_EXACT`). It was
  missing, so a remote session without the second step could sign Antigravity out though it could not start a
  plain sign-in.
- In a shown window the state is never "signing out": the panel says Antigravity is still signed in to the earlier
  account and to sign out in the window, and stops saying so once the person has.
- Neither connected box points at Use a different account on Windows, which has no such button.
- A timed-out Enter no longer forgets the sign-in (it may not have landed); the menu or code screen that follows a
  real sign-out forgets it.
- A log small enough for both stretches is read whole; a last line still being written is not shown.
- Closing the dialog during the sign-out repaints the list, as Stop does.
- Left (nits): the warning's status line is hidden at rest, so some screen readers may not read it when it appears
  (its words are also the button's title and the button's own name changes); `/api/accounts` reads agy's log
  folder on each call (a directory listing and at most five small reads).

## Added in review 4

- **An address cut short on agy's ready line is not another account.** A narrower shown window can redraw the line
  with the address shortened; that read as a new sign-in and could finish the switch as the account being left.
  Two addresses are different accounts only when both are whole and neither is the start of the other.
- A trust step left from before the sign-out is cleared, so a signed-out agy is not asked whether it is signed in.
- **A check already running when the sign-in is forgotten does not put it back** (Check now pressed, then Use a
  different account): its yes is "could not confirm" to every caller and is not remembered.
- The shown-window words say to clear the line before typing the command (Kosmos may have typed it already).
- **Sign in again on a signed-in agy** now ends on the "already signed in, Google did not ask" box too.
- Left (nits): during a switch the step can read "Opening Google's sign-in" for a second between two signing-out
  lines; a switch stopped before the sign-out leaves first run thinking Gemini is not ready until the next check.

## Added in review 5 (nothing above minor)

- A switch that ends done never says "already signed in".
- The sign-out command is not typed while the trust question is still the thing to answer.
- A check asked after a forget does not share the run from before it; it waits for that run and asks afresh.
- The page's done path passing "already" on is tested.
- Behaviour change to know: Remove pressed while Check now is running now keeps the row removed, and that Check now
  says the sign-in changed while Antigravity was being asked. Before, the row came back.

## Added in review 6 (nothing above minor)

- The wait for the trust question to clear is bounded: after the usual moment it is shown as stuck (nothing was
  typed), which offers the window, where before it could sit at "signing out" for the half hour.
- The switch address refuses on Windows at the server too.
- Three design-shot screens for the row (at rest, armed, signing out) in `docs/browser-checks/mobile-shots.js`.

## Added in review 7 (nothing above minor; the reviewer would merge)

- **After a sign-out Kosmos saw, agy's logs from before it name nobody.** The hidden sign-in's own log began as the
  account that was left, and whether agy writes the new account into it is not measured, so the row could have
  said "Signed in as" the account just left. An address shows again only from a run that started later (the check
  that confirms the new sign-in is one). The usage gate uses the same rule, which closes most of the gap left in
  review 1. Kept in memory only; a sign-out done outside Kosmos is still not seen.
- The trust wait has its own words ("Antigravity did not show its prompt") and carries on by itself when the prompt
  comes late.

## Found by the design shots, after the review loop (12-03)

- **On a computer where Antigravity is installed, the switch stopped itself.** The second press started the switch,
  then the dialog's own runner read answered and put the Gemini choice back over the step, which stops the sign-in
  (the page asked the switch address, then the stop address). Seven review rounds and the page check missed it: the
  check's stub says "not installed", where the two reads finish together in the right order. Sign in again takes
  the same path and has since September. Fixed: a late runner read does not put the choice back once a sign-in has
  started. A page-check arm for the installed case was seen red before the fix.
- **And then the step was written into a box nobody could see.** With that fixed, the shot of the signing-out step
  showed an empty Add a provider dialog: Gemini's whole box is un-hidden by the runner read, which was still out.
  The page check passed on it, because it asked whether the step was un-hidden, not whether it was drawn. The step
  now shows the box itself; the check and the shot both require the words to be on screen. The page-check arm for
  this was not run red by itself: the evidence of the defect is the shot taken at 52e8d365b7.
- Also after the loop: full validation was red on `web.models-ios-parity-8959.test.js` (it lifts the row code and
  did not supply the Windows question). Fixed.

## Tests

- `engine/agyaccount-9809.test.js`, `engine/agyusage-6176.test.js` (keychain arm), `engine/agysignin.test.js`
  (eight #9809 tests, one through a real tmux), `server.runners.test.js` (the row's email, the switch address),
  `web.agy-on-3568.test.js`, `web.agy-row-3998.test.js`, `docs/browser-checks/render-settings-agy-3874.js`.
- Mutations run and seen red: Enter without the suggestion line, the ready screen asked while switching, no forget
  on Enter, typing in a shown window, no forget on the menu, one press signing out, the switch outliving its start,
  a plain sign-in using the switch address, Sign in again switching, the warning shown unarmed.
