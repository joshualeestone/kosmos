# kosmos#11265: Sign in again, a spinner on Finishing and an empty code field for each account

Josh, 12-16 08:32 CST, refreshing agents' Claude logins from the login-expiry notice (Refresh login opens the
"Sign in again" box, kosmos#7198):

1. "Finishing..." showed nothing moving, so it looked stuck.
2. After refreshing one account, Refresh login for a second account opened with the first sign-in's code still in the
   code field, as if that step were done.

## Finished looks like

On a throwaway board, two accounts refreshed one after the other: the second box opens with an empty code field, and
the Finishing step shows the board's moving spinner. A browser check proves both, with a control on main's page, and
pictures of both are on the card before the PR.

## What changes (web/index.html only, plus one browser check)

- **Spinner.** `#acct-flow-say` now sits in a flex row beside `#acct-flow-spin`, the board's standard small spinner
  (`.spin.spin-sweep`, `--sz:14px`, `aria-hidden`; the line itself stays the `role=status` live region).
  `acctFlowPaint` shows it only on `signin-completing`, the same rule first run's own Finishing step uses (its #11
  comment: a spinner while the screen waits on the PERSON would misstate who it is waiting on). Hidden when the flow
  ends.
- **Code field.** The root cause: nothing emptied `#acct-code` except a rejected code. It is now emptied:
  - when a sign-in ends, in `acctFlowPaint`'s ended branch (this alone fixes Josh's exact path: account one connects,
    account two opens);
  - when the box opens: `openAcctReauth`, `openAcctReauthOpenai`, `openAcctReauthGrok`, `openAcctAdd`, through a new
    `acctFlowReset()`;
  - when it closes (`closeAcctAdd`) and when Stop this sign-in is pressed.
- **Stop's receipt** (found in review): the code is emptied only on a real stop. Read as first run's `frConnCancel` reads
  it: a 200 carrying a live phase is the engine refusing (another Kosmos window owns the sign-in), said as such, code
  kept; any other error answer claims nothing ("could not confirm"), because the engine can stop and then fail tidying
  up, and the poll shows the real state. Before, every answer said "Stopped".
  `acctFlowReset()` also clears the earlier step's line, spinner and copy receipt, but only when no sign-in is live:
  a live sign-in's line is repainted by the poll only when the step changes, so clearing it would leave the step
  with no words.

## Decisions

- **The field is emptied on open and close even while a sign-in is still live.** Rejected: keeping a typed-but-unsent
  code across a close and reopen. The card asks for every open and close, the engine runs one Claude sign-in at a
  time, so a reopen can be for another account, and the cost is one re-paste. Weakest premise: a person who closes the
  box by accident mid-code has to paste again. Would change my mind: Josh saying the code should survive a reopen of
  the same account.
- **Spinner only on Finishing**, not on the earlier "getting ready" steps. The card names Finishing; the earlier steps
  are short and first run deliberately has no spinner there either.

## Out of scope, noted

- If account one's sign-in is still Finishing when Sign in again opens for account two, the box shows account one's
  live step under account two's title. That is the engine's one-sign-in-at-a-time model, not this card. Since
  Sign in again now sends focus to a live sign-in's code field (as Add a provider already did), a code typed there
  goes to account one's sign-in; a follow-up card should make the box name the account a live sign-in belongs to.

## Verify

- `docs/browser-checks/render-signin-again-11265.js`: every arm passes on the branch; on main's page the spinner,
  empty-field, opener and Stop arms fail, including the second account's box holding the first code ("654321").
- Existing accounts tests (`web.accounts-add`, `web.reauth-1492`, all `web.*`), the repo-wide lints, both browser-check
  gates, and `render-acct-stop-focus-4271.js`.
