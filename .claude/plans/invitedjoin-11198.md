# invitedjoin-11198: an invited person joins their company with one button

Card: kosmos#11198 (part of #11099). Server part: kosmos-relay, branch of the same name.

## What
Settings > Kosmos+ offers the invites Kosmos+ holds for the signed-in address: the company's name, what joining gives
the company, and Join. No code is typed.

## How
- The check #10756 already makes (preview `{ member, peek }`, a status read) also carries `invites` for somebody in no
  company: `{ id, name }`, at most five, cleaned in `engine/orgenroll.js cleanInvites`.
- Join sends `invite:<id>` where a code goes, through the same preview, one-time ticket and enroll.
- An older server sends no `invites`, so the page is as before.

## Decided
- What joining gives the company is said before the press. Josh ruled (#5791, 10-10) that a typed code needs no such
  step; here an invite can appear unasked, since anyone can make a company and invite any address.
- Plain member invites to companies only (the server's rule). Admin, recovery, reviewer and family invites need a code.
- An invite's press never moves an existing membership; #10756's offer does that, and says what stops.
- Cancel sets the shown invites aside until a different one arrives.

## Weakest premise
That the words under the company's name are enough to stop somebody joining a stranger's company. If not, show who
made the invite, or offer only invites from a company with a proven domain.

## Order
Pictures to Josh first (Splinter's rule). No PR until he has seen them. The server part goes before this is useful.
