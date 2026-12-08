# openaccount-10498: say who can read an unsealed own room, and what keeps a computer out (kosmos#10498, slice 1)

## The gap
A room shared with the person's other computers while UNSEALED (version 3 own code) keeps no list of them on the board:
allowOwn's clear branch pins nothing and ownAllowed reads only a sealed room's key holders, so "Your other computers in
this room" never appears. The relay seats any computer of the account in such a room (kosmos-relay fed.rs
mac_own_room_ticket, "while unsealed, any of the account's computers is admitted"). The screen showed nothing, which
reads as "nobody".

## What keeps a computer out (read from kosmos-relay origin/main, not measured end to end)
A seat ticket needs a request the computer signs (mac_caller_once); a retired computer is refused on every signed route
and by the relay standing check (auth.rs retired_refusal, kosmos#6390). A signed-in phone or browser retires a computer
(second.rs remove_mac). Sign out everywhere does not (the computer's key still signs).

## Change
- engine/fedseats.js: ownOpenToAccount(projectId) = owner link, selfShared, and ownerClearRoom (unsealed, readable).
- server.js: GET /api/federation/own-allowed adds openToAccount: true only when true, so every other answer keeps
  its exact shape (server.ownremove-7028 pins { computers: [] }).
- web/index.html: FED_OWN carries openToAccount by the list's miss rule; fedOwnHtml, when the list is empty and the
  room is open, says: "Every computer on your Kosmos+ account can read this project. Allowing a computer only lets it post here. To keep a computer out, remove it on your account
  page: it stops reading within about ten minutes, and what it already read stays on it." fedOwnSig includes the flag;
  fedOwnOpenKept states the miss rule once.
- Review 1 (Opus): copy (no "signed in", which reads as "sign out to keep it out"; "Allowing a computer" instead of a
  dangling "that computer"; where removal happens) and the timing: an already-seated computer keeps its room ticket
  (300 s) plus up to one more lifetime of grace, so up to about ten minutes; the standing check covers tunnels, not seats.

## Not done (slice 2, design on the card)
A real Remove for unsealed own rooms. Lifting the refusal to seal such a room must first re-decide letIn
(engine/federation.js, the note above selfSharedRef).

## Tests
engine/fedseats.openaccount-10498 (7, mutation-checked: dropping selfShared reds one), server.ownremove-7028 (+1, with
the old-shape control), web.ownopen-10498 (6, the real fedOwnHtml/fedOwnSig/fedOwnOpenKept). Every test naming fedseats, fedOwn or
own-allowed: 447/447 across 16 files.

## Review 2 (Sonnet)
No BLOCKER or MAJOR. Fixed: the grace citation (kosmos#6636), and a pin that fedOwnLoad passes (allowedAns, prev,
allowedMissed) in that order and stores the flag. Left as named: ownOpenToAccount on an unreadable room is not tested
(ownerClearRoom answers false when the room state cannot be read, so the line is not shown, the safe side).

## Review 3 (Opus)
No BLOCKER or MAJOR. Confirmed: unreadable rooms or links records answer false. Fixed: the clause "While nobody from
outside your account is in this project" is dropped (an old room with pre-#3728 guests later shared with own computers
could still show the line, and the clause would read as a promise); a test for a sealing invite in flight (stashed,
link not yet marked), with its open control first.

## Review 4 (Sonnet)
NITs only. Fixed the test counts above. Kept "project" in the sentence beside the "room" heading: project is the
word the rest of the page uses for the thing a person opened.
