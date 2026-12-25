# appemail-11801: change the account's email from the iPhone's Kosmos+ account screen

Card: kosmos#11801, second half ("from the account page and from the app's Settings"). The account page half is
kosmos-relay #1141 and #1143, live and walked end to end on prod 2026-12-25 12:08 (results on the card).

## Decision (posted on the card 12-25 12:2x)

A native Email address section on the iPhone's Kosmos+ account screen (AccountView, the screen Settings opens since
kosmos#8959), built as its other sections are: a UIKit-free logic file that compiles for macOS, its own LogicTests
runner, a CI step, and the words compared with the web page where kosmos-relay is checked out beside it.

Rejected: a Settings row that opens the web page (the screen went native so Settings stops sending people to the web);
Android in this slice (Android has no account screen at all: a missing screen, its own card).

Josh 12-17 ("absolute simplification", relayed by Splinter 12-25): the section is the address and the change step
only, no explainer text. So the app drops the page's "It works for N minutes".

Kept, decided in review round 2: the sent line's "unless another Kosmos+ account already uses that address". Kosmos+
answers a start the same whether or not the address is taken (no existence oracle) and sends no code for a taken one,
so without the clause the sentence is untrue for that person, who then waits for a code that never comes. That is a
true statement the screen needs, not explainer text. Weakest premise: that the ruling was about explanation, not
about every clause; if Josh reads it as covering this one, it is a one-line change to drop.

## Routes (kosmos-relay coordinator/src/account_email.rs), this iPhone's session as the bearer

- POST /v1/account/email/start {email} -> 200 {expires_in}; refusals with codes step_up_required,
  session_not_allowed, email_managed_by_company, sso_required, or a sentence in `error`.
- POST /v1/account/email/confirm {email, code} -> 200 {email}; email_unavailable (back to the address step),
  email_moved (changed elsewhere), a 5xx or no body (cannot tell: read /me, as the page's aeLost).

## Pieces

1. ios/Kosmos/AccountEmailLogic.swift: request builders, the refusal words (the page's aeWords), the sent line, the
   success line, what a confirm answer means (changed / back to ask / moved / lost / refused).
2. ios/LogicTests/accountemail/main.swift + run-accountemail.sh: the logic proven (the runner takes a source folder, so mutants run against a changed copy), and the words
   compared with signin.html when KOSMOS_RELAY is not empty.
3. ios/Kosmos/AccountView.swift: the Email address section (the only place the address is shown, since the follow-up commit c80c191595): Change; then the new address and Send a code;
   then the code and Change my email address; Send a new code; Keep my current address. After a change, the screen's
   `email` is the new one.
4. .github/workflows/ios.yml: the runner's step.

## Weakest premise

That the phone's own session is an ALLOWED sign-in (the route requires STATUS_ACKED). The phone's sign-in already
waits for the Allow (NativeSignIn polls /v1/account/me), so it should be. If not, the web row is the answer.
