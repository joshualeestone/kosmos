# invitepaid-10538: say Kosmos+ is needed before a guest reaches the checkout

Card: joshualeestone/kosmos#10538 (Mona Lisa). From the outside-guest walk, 2026-12-08.

## Problem

An invited person with no Kosmos+ account follows the invitation, signs up, and first learns at the payment page
that Kosmos+ costs money. Nothing earlier says joining needs an account or that the inviter may have a code.
Ruling (Splinter relaying Kitty, 16:24): the words may say plainly that joining needs a Kosmos+ account; no
price and no code name in product text.

## Change

1. `fedInviteText` step 1: get Kosmos at installkosmos.com; joining needs a Kosmos+ account: sign in to Kosmos+,
   or, if you do not have one, ask <inviter> whether they have a sign-up code for you before you sign up; signing
   up asks for a code sent to your email, then a phone number or an authenticator app, then the sign-up code on
   the payment page. The ask target is the inviter's name, else "whoever sent you this" (never an address; review 2).
   The sign-up steps sit on their own indented line under step 1 (review 2).
   The inviter's code is always called a "sign-up code", so it is never confused with the invite code in step 3
   (review iteration 1).
2. The shared Kosmos+ prompt (`showPlusGate`) gains `#plus-gate-note`, shown only for `join`:
   `PLUS_GATE_JOIN_NOTE`, which names the same "sign-up code". Josh's own sentence above it is unchanged. The modal's aria-describedby names both.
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

`web.invitepaid-10538.test.js` (4 tests); render-federation-invite-4649 (182 checks), render-fed-plus-gate,
render-plus-gate-1615, web.fed-plus-gate, web.modal-way-out-1316 pass.
