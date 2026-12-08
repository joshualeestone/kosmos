# signin-10537: "I already have Kosmos+, sign in" on the Kosmos+ prompt (kosmos#10537)

Stacked on invitepaid-10538 (#10538 changes the same prompt). Its PR opens after #10538 merges.

## Finished looks like
A signed-out board on Join a project (or Connect) shows Josh's sentence unchanged, his "Sign up for Kosmos+" button,
and under them a quieter "I already have Kosmos+, sign in", which opens Settings' Kosmos+ sign-in at its email step.
A member told "coming soon" sees neither button (the control).

## Changes
1. `web/index.html` markup: a `<p class="rm-small plus-gate-signin-row">` under `.rm-acts` holding
   `<button type="button" class="plus-signin-link" id="plus-gate-signin">I already have Kosmos+, sign in</button>`.
2. `showPlusGate` hides the row with Josh's button (member).
3. Click: `hidePlusGate(); fedPlusSignupGo(); plusSiEnter();`, the same step as Settings' "Already a member? Sign in".
4. The prompt's Tab trap includes the new button; anything inside a hidden ancestor is skipped.
5. CSS: link-look button, 44px target, beside the global `.plus-signin-link` rules.
6. `web.signin-10537.test.js` (5 tests); a control (button left out of the Tab trap) turns the Tab test red.

## Decisions
- Call (Mona Lisa, design, on the card): keep Josh's words and button, add a second quieter action. Rejected: changing
  his button's words.
- It goes to the sign-in email step, not the section's top: a person who says they have an account wants to sign in.
- It shows for Connect too: Connect's sentence asks for a signed-in Kosmos+ user, so sign-in applies there.
- Weakest premise: that a signed-out member reaching this prompt is common; it needs a sign-out or a new computer.
