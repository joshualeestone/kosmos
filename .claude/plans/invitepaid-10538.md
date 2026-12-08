# invitepaid-10538: say Kosmos+ is needed before a guest reaches the checkout

Card: joshualeestone/kosmos#10538 (Mona Lisa). From the outside-guest walk, 2026-12-08.

## Problem

An invited person with no Kosmos+ account follows the invitation, signs up, and first learns at the payment page
that Kosmos+ costs money. Nothing earlier says joining needs an account or that the inviter may have a code.
Ruling (Splinter relaying Kitty, 16:24): the words may say plainly that joining needs a Kosmos+ account; no
price and no code name in product text.

## Change

1. `fedInviteText` step 1 becomes three lines: get Kosmos at installkosmos.com; then, indented, "Joining needs a
   Kosmos+ account. If you have one, sign in to Kosmos+. If not, ask <name> whether they have a sign-up code for you
   before you sign up."; then, indented, what signing up asks for (a six-digit code sent to your email, so it is not confused with the sign-up code), ending at the payment page "where a sign-up code
   goes if you were given one" (the code is optional; review 3). The ask target is the inviter's name, else
   "whoever sent you this", never an address (review 2). The inviter's code is always a "sign-up code", distinct
   from the invite code in step 3, which now says "Paste the invite code below" (reviews 1, 5 and 7). The indented lines rely on leading spaces, which some paste targets
   strip; accepted, since they then read as plain lines under step 1.
2. The shared Kosmos+ prompt (`showPlusGate`) gains `#plus-gate-note`, shown only for `join`:
   `PLUS_GATE_JOIN_NOTE`, which asks the same hedged question ("whether they have a sign-up code for you"). Josh's own sentence above it is unchanged. The modal's aria-describedby names both.
3. `docs/browser-checks/render-federation-invite-4649.js` expects the new step 1 text;
   `docs/browser-checks/render-fed-plus-gate.js` asserts the note shows for Join and not for Connect or a member.

## Decisions

- Rejected: a price in the text (ruled out), naming the beta code (ruled out), a separate screen.
- The sign-up steps (email code, second step, code on the payment page) stay in the text although they describe the
  Kosmos+ sign-up, which lives in the relay repo: Splinter (16:32) asked for exactly those three in the invitation,
  because each one stopped the walk. Rejected: shortening to the payment page only.
- Weakest premise: that the sign-up order (email code, second step, code on the payment page) stays as walked on
  2026-12-08. If sign-up changes, step 1 goes stale; the 4649 check pins the text, not the flow.

## Tests

`web.invitepaid-10538.test.js` (5 tests, one on fedInviteText's step 1 for the name, address-only and neither cases; asking by address turns it red); render-federation-invite-4649 (182 checks), render-fed-plus-gate,
render-plus-gate-1615, web.fed-plus-gate, web.modal-way-out-1316 pass.

- The Join note starts at its new information ("If someone invited you and you do not have a Kosmos+ account, ..."), so it
  does not repeat Josh's sentence just above it (review 5).
- The Join note shows for every non-member who picks Join, invited or not. Kept: it starts "If someone invited you", so
  a person nobody invited reads it as not about them, and the Join prompt cannot tell who was invited (the code is
  entered after it). Rejected: hiding it until a code is pasted, which is after the account question it answers
  (review 6).
