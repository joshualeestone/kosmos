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
  phone challenge, enrol-only token); the phone step and the enrolment confirm carry it on. The session slot also keeps
  the coordinator's `account_address`.
- Full register, on success: `write({ email })`, as `setupComplete` does.
- The #1010 shortcut (already set up at this name): it KEEPS the enrolment already here, which may be another account's
  (its documented account-switch edge). So it saves the email only when the coordinator said this sign-in's account owns
  the address this computer holds (`accountAddress === have`). A computer signed in before this change heals on its next
  sign-in of the same account.
- Nothing is saved at start or verify, so the comment's concern (no email from an abandoned sign-in, no stale status
  sentence) still holds.

## Rejected

- Have the admin key route ask the coordinator for this computer's account email: a network call on a Settings read,
  and a second source of the same fact; the setup flow already makes the settings email the source.
- Save at verify: an abandoned sign-in would leave an email behind, which is what the existing comment forbids.

## Weakest premise

That `account_address` from the verify answer identifies the account well enough for the shortcut. An account with no
address yet (or a coordinator that predates the field) sends none, so the shortcut saves nothing; such a computer is
not at the shortcut in the first place (the shortcut needs an address here at the same name), so the residual is a
computer whose address the account owns but whose coordinator omitted the field, which then stays unsaved until a
fresh register.

## Tests (engine/remote.test.js)

- saved after register and not before (start, verify and a refused register save nothing); control: the email step
  saves nothing.
- carried through the phone step.
- the shortcut: another account at the same name saves nothing; the account that owns the address saves its email.
- Mutations: each of the register write, the address check, the phone-step carry and the shortcut write goes red.
