# recentinvite-9852: inviting into a project from a laptop window, with no ten-minute wall (kosmos#9852, #8785)

Josh, 09:24 12-08: in a window his laptop opened on his Mac through Kosmos+, "Invite someone outside your Kosmos" said
"You are using Kosmos from another computer, and this needs a sign-in from the last few minutes, which this window
does not have." His ruling of 11-19 (#8785): a full sign-in holds; no ten-minute step-ups. Splinter 09:26: decide the
design; 0.8.53 waits for this pull request. Design written on #9852 (comments of 09:3x CST) and accepted by Splinter.

## Cause
server.js `REMOTE_RECENT_ONLY` listed POST /api/federation/invite (and join, own-code), and `REMOTE_RECENT_PATTERNS`
listed a project's webhooks. On those, a window opened by a ticket (no sign-in of its own) got `REMOTE_STEP_UP_ELSEWHERE`
outright (no code can open it), and a full sign-in had to be under 12 minutes old. The coordinator's invite
(kosmos-relay fed.rs mac_invite, signed by this Mac) checks no session age, so this list is the only gate.

## The change
- The four one-project routes leave the time bound: federation invite, join, own-code, and project webhooks. They stay
  gated (REMOTE_STEP_UP_EXACT, REMOTE_STEP_UP_PATTERNS), as owner actions like making an agent: a full sign-in of any
  age passes; a ticket window is offered the code (REMOTE_STEP_UP_HERE) and passes once it is typed there, held for the
  window's life (stepup HELD_MS, the window itself ends at 24 hours in the connector), never FRESH_MS.
- REMOTE_RECENT_PATTERNS is now empty; kept, since remoteStepUpRefusal reads it.
- Comments say which acts stay bounded and why.

## Kept on the bound, not loosened
Resetting the second factor; signing this computer in to an account, setting it up, forgetting its enrolment; company
enrolment and company start; own-allow and own-confirm (a sealed room's key to another computer); Download my Kosmos.
Untouched: allowing a new device (remoteAllowCheck), ticket minting, and a ticket window still needing its own code.

## The call
- One project, undone by removing (the invitee, the joined room, the code, the webhook): an owner's action under the
  ruling. Rejected: a ticket window passing with no code of its own (it carries no proof the person is at the laptop,
  the one thing a stolen session lacks); dropping the bound everywhere (the kept routes change who owns the account or
  the computer); raising 12 minutes to a day (still a timer he hits).
- Weakest premise: "undone by removing" for an invite. Once accepted, the invitee has read the project until removed.
- What would change my mind: a moved route that replaces who the account is, or hands away more than one project.
- How long the typed code holds: this pull request keeps the window's day. 30 days rolling, keyed on the browser's
  cookie and kept on disk, is its own pull request (decided on #9852), because it changes what a stolen cookie is worth.

## Measured
The eleven test files that name these routes: 216/216. New arms: the four routes pass a full sign-in 30 s, 12 min, a
day and a year old, and still refuse no second step and a time from the future; a ticket window is offered the code
on each, and a code typed 11 hours earlier in that window opens each (controls: the same window on second-reset still
refused; another window with the same cookie still asked). Mutation: invite put back on the bound; three tests red.
No web/, ios/, relay or package.json change.
