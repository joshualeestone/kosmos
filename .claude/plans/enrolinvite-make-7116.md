# enrolinvite-make-7116: kosmos#7116 step 2, slice 2a (making a computer's invite)

Stacked on enrolscreen-7116 (PR #11971, slice 1, not merged yet). Relay half: kosmos-relay #1167, merged
2026-12-29 (the members route and its tunnel entry are on relay main). Split out of enrolinvite-7116 by Splinter's ruling of 2026-12-29 18:31, after 40 review rounds on the
whole slice did not converge. The reference for the whole slice is the tag enrolinvite-7116-ref-40rounds
(70a8c2f068). Slice 2b (enrolinvite-paste-7116, stacked on this branch) is the member's computer pasting the invite.

## Finished looks like
An admin's computer (holding the company's admin key) can list the company's members, make an invite for a current
member and keep its code here, and show the invite with Copy. Slice 1's list offers no Approve on a request its own
computer has not signed yet. All of it off unless KOSMOS_ORG_DEVKEY_ENROL=1.

## What it is
- engine/devkeyinvite.js: encode/decode a one-line invite (`kosmos-computer-invite-1.` + base64url JSON of org,
  member account id, inviter admin id, 16-byte code hex, member email); members() over enrolsign.members (new relay
  route); invite() re-reads members, makes a code with devkeyenrol.newJoinCode, keeps it with
  enrolsign.keepJoinCode. decode() lives here so the one invite format has one owner; slice 2b only decodes.
- engine/enrolsign.js: members() for POST /v1/org/devkey-enrol/members; an own_lineage refusal says whether it is final.
- engine/devkeyapprove.js: a pending row not yet signed by its own computer (keySigned false) shows no Approve, and an
  approval of one is refused.
- server.js: GET /api/org/devkeys/members, POST /api/org/devkeys/invite, both in REMOTE_STEP_UP_EXACT; GET
  /api/org/devkeys adds `org` (the company id) and `keyUnread` (one failed read of the admin key record).
- web/index.html: #plus-org-dkinvite (admin key here), plusDkBoxes and friends.

## Decisions
- The invite carries the member's account id and email (Kosmos+'s word). Slice 2b checks both.
- Slice 1's list offers no Approve on a request its own computer has not signed yet (keySigned false).
- Rejected: a short human-typable code. The invite must carry org, member, inviter and 128 bits of code; it is
  copied and pasted, so length costs nothing.
- Rejected: reading the member list every minute. It is read only when the admin presses Choose a member.
- An email listed for two accounts (case ignored), or one this computer cannot read, is left out of the list, and the page
  says how many for each reason (2a round 11). Make invite says unclear only if the email became a twin after the list was read.

- Make invite clears the invite on screen before it asks (round 21), so an old join code is never shown beside a new
  attempt; if the request then fails, the old invite is not shown again (2a rounds 12 and 15, deliberate).

## Weakest premise

- 2a round 17: the invite names this computer's enrolled company, while Kosmos+ lists the members of the company it has
  the account in now; its members answer carries no company id, so a stale record here makes an invite that cannot work
  (slice 1 and 2b refuse it, nothing wrong is enrolled). Closing it needs the relay to echo the company id.
Which account id is which email is the coordinator's word. A breached coordinator that lies in both can have one
member's computer key recorded under another member. Recorded for the switch-on decision; not fixed in this slice.
A connector already installed on an admin computer, built before relay #1167, lacks devkey-enrol/members in
MAC_REQUEST_ROUTES; until it is updated the invite form says Kosmos+ could not be asked (dark anyway).
Switch-on check (round 11): Approve needs keySigned: true on each pending row, so the relay's pending must always
send it; a row without it reads as waiting for that computer and cannot be approved (fails closed).
Switch-on check (2a round 1): whether an own_lineage refusal is final is read from the coordinator's sentence
(macs.rs held_refusal), since the relay sends no code for it. 2a round 9: the waiting sentence is now matched too (its first
clause, which the relay keeps word for word), and any other sentence is said as unknown, never guessed. A code or flag from the relay is the fix, a relay change
for the switch-on, not this slice.
Switch-on check (2a round 1): a connector built without devkey-enrol/members never reaches the coordinator, so the
invite form says Kosmos+ could not be asked, and trying again cannot help. Confirm the admin computers' connectors.
Round 19: GET /api/org/devkeys/members (every member's email) needs a fresh sign-in from a remote session, as the
POST does. Slice 1's GET /api/org/devkeys does not yet; decide that at the switch-on.

## Review
Blind rounds alternating opus and sonnet; per-round findings and fixes are in the pre-challenge proof. The 40 rounds
on the whole slice are in the reference tag's history. Deferred:
- Two tabs making an invite for the same member keep only the last code; the first tab's invite then fails closed at
  the inviter's review (round 7). Not serialised, as nothing is lost and nothing wrong is enrolled.
- The page's fallback sentences repeat the engine's (round 5): the page cannot import them, as elsewhere in this file.

## Copy Josh has not seen
Mona Lisa's copy: SAY.made (30 days, and an hour once approved, per enrolsign CODE_MAX_AGE_MS and BOUND_MAX_AGE_MS),
the own_lineage sentences, and the page's "The member that invite was for is no longer listed" line.
Decided (2a round 5): one failed read of the admin key keeps the waiting list and the invite box (round 24/33); a
second in a row is read as no admin key, so a record that stays damaged no longer shows a stale list with Approve.
Approving through an unreadable admin key now says the admin key, not the company, could not be read.
Switch-on check (2a round 6): SAY.made names the paste field in Settings, Kosmos+, which is slice 2b. The switch
stays off until 2b is merged too.
