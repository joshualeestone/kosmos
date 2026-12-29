# enrolinvite-7116: kosmos#7116 step 2, slice 2 (a computer's invite)

Stacked on enrolscreen-7116 (PR #11971, slice 1, not merged yet). Relay half: kosmos-relay branch devkeymembers-7116.

## Finished looks like
An admin's computer (holding the company's admin key) can make an invite for a current member and keeps its code;
the member's computer pastes it, starts its enrolment request with its own device key, and shows the key's
fingerprint; slice 1's screen on the inviting admin's computer then reads that request as "You invited this
computer". All of it off unless KOSMOS_ORG_DEVKEY_ENROL=1.

## What it is
- engine/devkeyinvite.js: encode/decode a one-line invite (`kosmos-computer-invite-1.` + base64url JSON of org,
  member account id, inviter admin id, 16-byte code hex); members() over enrolsign.members (new relay route);
  invite() re-reads members, makes a code with devkeyenrol.newJoinCode, keeps it with enrolsign.keepJoinCode;
  join() checks the invite's org is this computer's, calls enrolsign.startAndSign, answers the fingerprint.
- engine/enrolsign.js: members() for POST /v1/org/devkey-enrol/members.
- server.js: GET /api/org/devkeys/members, POST /api/org/devkeys/invite, POST /api/org/devkeys/join; both POSTs in
  REMOTE_STEP_UP_EXACT; GET /api/org/devkeys adds `join: true` when on and in a company.
- web/index.html: #plus-org-dkinvite (admin key here) and #plus-org-dkjoin (in a company), plusDkBoxes and friends.
- Relay (devkeymembers-7116): POST /v1/org/devkey-enrol/members (admin only, Mac-signed, read-limited, dark where the
  devkey routes are); devkey-enrol/pending carries each entry's member email.

## Decisions
- The invite carries the member's account id; the member's computer does not know its own. A wrong one is safe:
  the coordinator builds bytes for the CALLING account, and deviceSign refuses bytes naming another member.
- The invite also names the member's email (Kosmos+'s word), and the member's computer refuses it before asking Kosmos+
  anything when it is signed in with another email: a start replaces that account's own waiting request (round 2).
  This stops an invite sent to the wrong person. It cannot stop a made-up one (nothing signs an invite): a member who
  pastes a forged invite naming their own email can lose their own waiting request at Kosmos+, and nothing is signed;
  pasting the real invite again restores it (round 5).
- Slice 1's list offers no Approve on a request its own computer has not signed yet (keySigned false), round 2.
- Rejected: a short human-typable code. The invite must carry org, member, inviter and 128 bits of code; it is
  copied and pasted, so length costs nothing.
- Rejected: reading the member list every minute. It is read only when the admin presses Choose a member.
- The member's computer shows its fingerprint only right after joining; it is not stored (a re-paste restarts).

## Weakest premise
That a person compares the fingerprint read aloud or sent by the member with the one on the admin's screen. The
inviter's check (kept code) covers a swapped key only on the inviting admin's computer; a second admin relies on
the comparison.
Second residual (relay review 2): which account id is which email is the coordinator's word, as is the member it
writes into start's bytes. A breached coordinator that lies in both can have one member's computer key recorded
under another member, and both screens then show the same fingerprint. The member's computer cannot check its own
account id independently today. Recorded for the switch-on decision; not fixed in this slice.
Relay needs a tunnel built with devkey-enrol/members in MAC_REQUEST_ROUTES on the Mac before the invite form can
read members; until then it says Kosmos+ could not be asked (dark anyway).
Switch-on check (round 11): Approve needs keySigned: true on each pending row, so the relay's pending must always
send it; a row without it reads as waiting for that computer and cannot be approved (fails closed).
Switch-on check (round 13): when the member's computer refuses the bytes start returned (another member, inviter,
invite or key), the request it just started stays open at Kosmos+ unsigned. Admins see it as waiting for that
computer, with no Approve, until Kosmos+ lets it lapse or the member pastes a right invite (a start replaces it).
Nothing is enrolled. Showing when such a request lapses is for the switch-on, not this slice.
Switch-on check (round 31): if escrowd later refuses the member's key signature, the coordinator clears it, and
the member's fresh paste starts a new entry that drops both admins' approvals; neither screen says so yet.
Switch-on check (round 33): an older tunnel or one lacking the route reports "did not answer" for a call that was
never sent, so the start path's unsure sentence can show then; confirm every member computer's tunnel first.
Round 19: GET /api/org/devkeys/members (every member's email) needs a fresh sign-in from a remote session, as the two
POSTs do. Slice 1's GET /api/org/devkeys does not yet; decide that at the switch-on.

## Review
Blind rounds alternating opus and sonnet; per-round findings and fixes are in the pre-challenge proof. Deferred:
- Two tabs making an invite for the same member keep only the last code; the first tab's invite then fails closed at
  the inviter's review (round 7). Not serialised, as nothing is lost and nothing wrong is enrolled.
- The page's fallback sentences repeat the engine's (round 5): the page cannot import them, as elsewhere in this file.
