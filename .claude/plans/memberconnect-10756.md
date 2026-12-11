# kosmos#10756: connect a member's new computer with no invite code

Owner: April (handed by PigeonPete, m13731, 2026-12-11 01:35 CST). Branch `memberconnect-10756`.

## Problem
A member of a company or family signs in to Kosmos+ on a new computer. To make it their work Kosmos, Settings asks for a join code, though Kosmos+ already knows they are a member. The server and coordinator already move a member's enrollment with no code (enroll with no code; contract v1.3), and the coordinator's status answer says the account is a member and carries the words. Only the screen is missing.

## Finished looks like (from the card)
1. On a computer signed in as a member whose Kosmos is not the connected one, the company section says which company they are in and offers to connect this computer, with no code to fill.
2. It says first that the other computer stops being the work Kosmos.
3. A family still shows its words before anything is accepted.
4. Somebody in no company sees the code field, as today.

## Decisions
1. **Engine (`engine/orgenroll.js`)**: `memberPreview(opts)` reads status and returns the move preview (`ok, move: true, org, role, consent, served, salt`) when status says member with org, role and consent; `{ ok: false, code: 'org_not_member' }` only when status says not a member; a refusal with no code when status could not be read or a member's answer was incomplete (so the page keeps the offer). `preview(code)`'s `org_already_member` branch calls it, so the two cannot drift. `memberPeek(opts)` returns `{ member: true, org: { name, slug, kind } }`, `{ member: false }`, or `{ member: null }` when status could not be read (the page then asks again in a minute), and binds nothing.
2. **Server (`POST /api/org/preview`)**: `{ member: true }` calls `memberPreview` and issues the one-time ticket with `code: null` (the move shape the enroll check already accepts). `{ member: true, peek: true }` calls `memberPeek` and issues no ticket, so the display check can never replace a ticket a code or a family's words are waiting on. Same isViaScreen gate as every org route.
3. **Page**: when the section is shown and this Kosmos is not the work Kosmos, `plusOrgMaybe` peeks at most once every 10 minutes, and never while busy or while family words are open. A member gets a block above the code entry: who they are a member of, then the warning that the other computer stops being the work Kosmos, then **Connect this computer**. Pressing it takes a fresh `{ member: true }` preview (with a ticket): for a company it enrolls with no code (as `plusOrgConnect`'s move path does); for a family it opens the family's words (`plusOrgFamilyShow`), and Accept and join sends the codeless enroll with `wordsShown`, as today. The member block opens the section on its own (finished 1); the code field stays under it for a code from another company or family, and shows alone for a non-member (finished 4).

## Rejected
- Peeking inside `GET /api/org`: that read runs every minute and would make a coordinator call each time.
- One `{ member: true }` call for both display and connect: its ticket would replace a code's or a family's ticket in flight.
- Hiding the code field for a member: it would stop a member joining a different company or family from this screen.

## Weakest premise
The coordinator's status answers `member: true` with the org for an account whose enrollment is on another computer. The engine's existing move path already relies on this (contract v1.3, tested in engine/orgenroll-5531.test.js), but no test here talks to a real coordinator.

## Tests
Engine: memberPreview and memberPeek against a fake remote (member, non-member, status without consent), and preview's org_already_member path unchanged. Server: `{ member: true }` issues a codeless ticket that enroll accepts; `{ member: true, peek: true }` issues none and leaves an existing ticket alone. Page: the member block's words, order and wiring (web test), and a browser check rendering it for a company and a family member.

## Deferred in review

- After a Leave whose confirmation has not reached Kosmos+ in 10 minutes (or after a join whose outcome is not known), the coordinator still answers member, so the offer can show under that line. GET /api/org does not report those states to the page. Accepted: the offer is then true (Kosmos+ still has the membership), it does not open the block on its own (memberDismissed), and pressing it goes through the engine's own enroll checks. Reporting those states would be a change to GET /api/org, out of this card's scope. What would change it: an enroll that goes through in one of those states and undoes a leave the person asked for.
- After Cancel or a Leave, the offer for THAT company or family no longer opens the block on its own for the rest of the session (the button still shows it); a different company or family does, and a sign-out clears it. When the slug was not known it is '*', which sets aside every offer until a sign-out. Chosen over re-opening after 10 minutes: the person set that one aside, and the block opening uninvited for it again reads as the page ignoring them.
- A sign-out while Connect this computer's preview or enroll is in flight: the press finishes and paints the joined view until the next paintPlus clears it. Same as Connect Account (plusOrgConnect) today, so not new here; the engine binds to whichever account signed the request. What would change it: a join recorded for an account that had signed out.
- Cancel before any membership is known sets aside every offer ('*') until a sign-out: the person closed the block before an offer could be shown.
