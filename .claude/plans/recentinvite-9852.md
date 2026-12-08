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
- A NAMED party into ONE project (the invitee, the joined room, the code, the webhook): an owner's action under the
  ruling. Said plainly (review 1): the party sees the room and, if sealed, its key; what it posts there this computer's
  agents may act on, with their shells; removing it stops that from then on and undoes nothing read or done. That is
  the reach making an agent already has, also off the bound. Rejected: a ticket window passing with no code of its own (it carries no proof the person is at the laptop,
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

## Review 1 (Opus, 12-08): not ready; 2 MAJOR, 2 MINOR, 1 NIT
- MAJOR, decided against the suggested fix: Splinter's 12-03 ruling (REMOTE_STEP_UP_OUTLIVES) says what lets another
  party in asks a code from the last ten minutes, so the reviewer asked to put the four routes there. That is the wall
  Josh hit at 09:24 and his 11-19 ruling removes; Splinter accepted the owner-action design at 09:28 today, which
  overrides 12-03 for these four. Fixed: that override is now written at REMOTE_STEP_UP_OUTLIVES and at
  REMOTE_RECENT_ONLY, so neither comment is false.
- MAJOR, fixed in words: "one project, undone by removing" understated it. Join and webhooks put this computer's agents
  at an outside party's posts, and an invitee to a sealed room is sent its key. The comment and the call above now say
  what is handed over. The reviewer's inversion: own-allow (the key to one of the owner's own computers) stays bounded
  while invite (the key to a person) does not. Kept, with the reason now written: own-allow lets in a COMPUTER that reads
  the room as one of the owner's own, which nobody in the room sees; an invitee is a named member everyone sees.
  Weakest premise added: that being seen in the room is the difference that matters. What would change my mind: a way
  an invitee reads a sealed room without appearing in it.
- MINOR, fixed: a test now pushes a pattern onto the (now empty) REMOTE_RECENT_PATTERNS and checks it bounds its route,
  and pins the list empty. REMOTE_RECENT_PATTERNS exported for it.
- MINOR, accepted: the other test's size check (>= 10) adds nothing beside the exact pin of 10.
- NIT, accepted: docs/browser-checks/render-fedinvreturn-8938.js names "refused for a fresh sign-in"; that flow still
  happens (a sign-in with no second step), only the words are dated. Left for a browser-check change.
The eleven files: 217/217.

## Review 2 (Sonnet, 12-08): ready; 3 MINOR, 3 NIT
- MINOR, fixed: the REMOTE_STEP_UP_EXACT comment still said "undone by removing"; now points at what each hands over.
- MINOR, fixed: own-code is not a named party. It shows a code for the owner's own computers, which lets nobody in by
  itself (own-allow, still bounded, does that); its one side effect, opening the room to the relay with a note, is said.
- MINOR, accepted: "nobody in the room sees" own-allow was only partly checked; the reviewer found no note on the
  allowing side. The reason stands as the weakest premise above.
- NIT, accepted: no test pins GET or DELETE on the moved routes; neither was gated before this branch, nothing moved.
- NIT, accepted: REMOTE_RECENT_PATTERNS exported mutable; the one test that changes it resets it in finally.
- NIT, accepted: the >= 10 size check, as in review 1.
Splinter, 09:34: the 12-03 rule is overridden for these four routes, with his 09:28 as the source; it stands for the
not-loosened list; the sentence on join and webhooks reaching this computer's agents stays on this plan.

## Review 3 (Opus, 12-08): not ready; 1 MAJOR, 2 MINOR, 2 NIT; all fixed in words
- MAJOR: "the own code lets nobody in by itself" is true only of a sealed room. In an unsealed room a computer that
  joins with the code reads it at once, and a modified client can post into it; the Allow only releases held posts.
  Kept off the bound anyway, with the reason now written: the code reaches only computers on the same Kosmos+ account
  (the coordinator seats an own room only for that account; not re-measured on the relay today), and whoever holds the
  account can make a fresh sign-in, so the twelve minutes protected nothing there. The comment now says what an
  unsealed room hands over. Weakest premise: the same-account limit, read from the code's comments, not the relay.
- MINOR: "removing stops it" is false for own-code in an unsealed room: nothing can take such a computer out
  (ownRemove needs a key). Said in the comment. That gap predates this branch (12-minute sign-in or not, the computer
  stays); it is its own card, not widened here.
- MINOR: the own-allow difference holds only for sealed rooms; the comment now says "in a sealed room".
- NIT: the federation line in REMOTE_STEP_UP_EXACT no longer says own code "lets another Kosmos in".
- NIT: the over-long comment line is rewrapped.

## Review 4 (Sonnet, 12-08): ready after wording; 2 MINOR, 2 NIT
- MINOR, fixed: "can post into it" now says Kosmos holds an unsealed own computer's posts until an Allow; only a
  modified client need not.
- MINOR, fixed: "the bound protected nothing" now names why: signing a computer in to the account stays bounded.
- NIT, fixed: the note is posted the first time the code is shown.
- NIT, accepted: the order of the removing sentences; the next sentence names the exception.
The unsealed own-room gap is filed as kosmos#10498 and named in the comment.

## Review 5 (Opus, 12-08): ready after one fix; 1 MINOR, 2 NIT
- MINOR, fixed: the parenthetical named the wrong guard (this computer's own sign-in routes). It now says what decides
  it: an own computer got onto the account through the account's own sign-in, not this board.
- NIT, fixed: the hold lasts up to an hour; semicolon.
- NIT, accepted: "opens the room to the relay" is exact only when nobody was invited first; that wording predates review 4.
