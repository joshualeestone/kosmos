# stepupdialog-8728: the second step typed where it was refused (kosmos#8728, board half)

## Why
Josh, 11-30, from the desktop app: Sign in again on another of his computers told him to sign out of Kosmos+ on two sites. That
window is let in by a ticket, so the gate has no sign-in to vouch for, and no refusal could help him.

## Plan
- [x] engine/stepup.js: ask Kosmos+ (through mac-request) whether a code is right; keep a right one ten minutes for one session
      (the gate's x-kosmos-session-id, and an HttpOnly cookie).
- [x] server.js: REMOTE_STEP_UP_HERE and the two routes; never a time-bounded route.
- [x] web/index.html: the code dialog, and the fetch wrapper repeats the refused request once.
- [x] Tests and a browser check.
- [x] Review; design review (Mona Lisa); full validation (see the proof). [ ] PR. Needs kosmos-relay stepup-8728 (deployed) and ticketsid-8728
      (the connector: the header, its capability, the two mac-request routes) in the bundle.

## Decisions
- Repeated by the page's one fetch wrapper, so every gated write continues by itself, not only a Claude sign-in. Only a text
  body, only after a press, once.
- The cookie is bound to the gate's per-session id (Baron Draxum's condition), in memory, ten minutes, not sliding.
- Time-bounded routes keep their own answer; their old words for a ticket session are a follow-up.
- Weakest premise: that Josh's window was a ticket session (read, not measured). An account with no second step at all is told so in the dialog.
