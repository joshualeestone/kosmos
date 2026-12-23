# signinemail-11773: a computer signed in to an existing account saves the account's email

Card: kosmos#11773 (filed by Ice Cream Kitty from the #8710 runner walk).

## Problem

`server.js` `/api/org/adminkey` offers the admin key only when this computer's Kosmos+ settings hold the person's email
(`remote.read().email`, once `remote.enrolled()`). Only the new-account setup saves it (`setupStart`, the company setup
finish). The in-app sign-in to an EXISTING account never saves it, by design (`signinStart`'s comment: no stale email from
an abandoned sign-in, no "waiting for the code sent to" sentence mid-flow). So an admin who made their account on the
web, then signed in on their computer, is told "Finish signing in to Kosmos+ on this computer first" forever.

## Call

Save the email in `signinRegister`, once the computer is registered, from the email the code was checked for.

- `absorbSession(data, email)`: the email `signinVerify` sent rides with every slot the sign-in holds (session token,
  phone challenge, enrol-only token). Each step reads the held email BEFORE its await and passes it on, so a second tab's
  sign-in that lands meanwhile cannot lend its email to this one.
- Full register, on success: saves the email read with the token before the register was sent, as the setup flow keeps
  it (`setupStart`, the company setup finish). A cancel (Sign out) that lands after the coordinator took the register saves it too, since the computer is
  that account's either way.
- The #1010 shortcut (already set up at this name) KEEPS the enrolment already here, which may be another account's
  (its documented account-switch edge). It saves the email only when the coordinator's session answer lists this
  computer among the signed-in account's own: its address in `addresses` (the account's live computers) or its name in
  `waiting_labels` (those waiting to be allowed). `account_address` cannot be the signal: the coordinator leaves it out exactly when
  the account's name is held by one of its own live computers, which is this case (relay signin.rs
  `owned_address_while_binding`).
- A register that failed or was cancelled after writing a whole new identity saves the email too (that identity is this
  account's); one that set nothing up saves none. A Forget that cancels it does not stop the save: a
  finished Forget clears the email, and a kept one leaves this identity, which is that account's.
- A completed Forget clears the email (a forgotten computer keeps none), so "waiting for the code sent to <email>" does
  not name the forgotten account after Remove this computer. A failed save is logged.
- The not-set-up status says "waiting for the code sent to <email>" only while this computer holds no identity yet; a
  saved email now outlives a register, so after one that failed it says "waiting for the sign-in in Settings".
- Left alone on purpose: a Sign out that lands after the coordinator took a COMPANY setup finish keeps an email an
  earlier sign-in saved (the finish saves its own only on success). Narrow, the switch is off after it, and the fix
  touches the setup path shared with the older email-code setup; noted on the card.
- Nothing is saved at start or verify, so the comment's concern (no email from an abandoned sign-in, no stale status
  sentence) still holds.

## Known limit: computers signed in before this change are NOT healed

The page hides the sign-in card once a computer is set up (web/index.html paintPlus: enrolled means the connected view,
and plusGateSignIn opens the wizard only when not enrolled), so an already set-up computer never reaches the shortcut
above. And no coordinator route a computer can call returns its account's email (the /v1/mac/ routes on relay main were
read; none carries one). So such a computer keeps "Finish signing in to Kosmos+ on this computer first" until it is
removed (Settings, Remove this computer) and signed in again, which runs a full register and saves the email. The heal
needs the coordinator to say it: kosmos#11775 proposes the account's email in the /v1/mac/standing answer this
computer already polls. The shortcut save stays: it covers a Try again at the same name while a sign-in is held.

## Rejected

- Have the admin key route ask the coordinator for this computer's account email: a network call on a Settings read,
  and a second source of the same fact; the setup flow already makes the settings email the source.
- Save at verify: an abandoned sign-in would leave an email behind, which is what the existing comment forbids.

## Weakest premise

That the session answer's `addresses` and `waiting_labels` name every computer of the account that this one could be.
A refused device's session lists none (relay#217), so a refused computer saves nothing there, which is the safe side.
The match is by NAME: the session answer carries no computer id, so a name is the strongest signal it offers (the same
one the #1010 shortcut itself trusts to call this computer "already set up"). Two unlikely cases fool it: a local
enrolment removed on the web whose name a live computer of the signing-in account has since taken, and a coordinator
changed without a Forget (a waiting label carries no domain). Either would save the account's email beside an
enrolment that is not its own.

## Tests (engine/remote.test.js)

- saved after register and not before (start, verify and a refused register save nothing); control: the email step
  saves nothing.
- carried through the phone step, and through the in-app second-factor enrolment.
- the shortcut: another account at the same name saves nothing; the account that lists this computer (live, or waiting
  to be allowed) saves its email.
- a second tab's verify that answers while a register is out does not put its email on that register.
- a Sign out after the coordinator took the register still saves the email.
- a second tab's verify landing while the phone step or the enrolment confirm is out does not lend its email.
- a register killed after writing a whole identity saves the email; one that wrote no certificate saves none.
- a Forget clears the email.
- Mutations: each guard (register's early read, the own-computer check, waiting_labels, the challenge and enrol slots,
  the confirm-enrol carry, the cancel save) goes red when removed.
