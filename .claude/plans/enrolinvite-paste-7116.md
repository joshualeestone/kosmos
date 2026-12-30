# enrolinvite-paste-7116: kosmos#7116 step 2, slice 2b (the member's computer pastes the invite)

Stacked on enrolinvite-make-7116 (slice 2a), which is stacked on enrolscreen-7116 (slice 1, PR #11971). Split out of
enrolinvite-7116 by Splinter's ruling of 2026-12-29 18:31. The reference for the whole slice is the tag
enrolinvite-7116-ref-40rounds (70a8c2f068); this branch's tree is that reference plus the three browser and unit red
controls the reference lacked (rounds 33, 36, 40) and the round 40 fix below.

## Finished looks like
A member's computer in a company can paste the invite an admin made (slice 2a), and then starts its enrolment
request with its own device key, signs it, and shows the key's fingerprint, the one the admins compare. Slice 1's
screen on the inviting admin's computer then reads that request as "You invited this computer". An invite for
another email is refused before Kosmos+ is asked, and says both emails and the way out. All of it off unless
KOSMOS_ORG_DEVKEY_ENROL=1.

## What it is
- engine/devkeyinvite.js: join() decodes the invite (slice 2a's decode), checks its company and email are this
  computer's, calls enrolsign.startAndSign, and reads every answer into a fixed sentence, with the fingerprint.
- engine/enrolsign.js: a refusal says when it never left this computer (notSent); a missing device key says so
  (missing); a refused signature carries the decoded bytes, so a request kept open can show its key.
- server.js: POST /api/org/devkeys/join, in REMOTE_STEP_UP_EXACT; it reads only the company, never the admin key
  record. GET /api/org/devkeys adds `join: true` when on and in a company.
- web/index.html: #plus-org-dkjoin (in a company), plusDkJoin.

## Decisions
- The invite carries the member's account id; the member's computer does not know its own. A wrong one is safe:
  the coordinator builds bytes for the CALLING account, and deviceSign refuses bytes naming another member.
- The member's computer refuses an invite naming another email before asking Kosmos+ anything: a start replaces
  that account's own waiting request (round 2). This stops an invite sent to the wrong person. It cannot stop a
  made-up one (nothing signs an invite): a member who pastes a forged invite naming their own email can lose their
  own waiting request at Kosmos+, and nothing is signed; pasting the real invite again restores it (round 5).
- Round 40: an admin can change a member's email (kosmos#11812) while the member's computer is still signed in with
  the old one, so every invite would read as another member's. The refusal names both emails and says this computer
  picks up a changed email by itself within a few minutes while Kosmos+ remote access is on (the standing refresh,
  remote.js saveAccountEmail), so paste again then; if not, ask the admin for one made for you. 2b round 3: the first
  wording said sign in again, which an enrolled computer has no way to do. The
  saved patch for this reused the key `otherEmail`, the admin key's sentence, so the later key would have replaced
  it; the key here is `emailChanged`, and a test pins that `otherEmail` is still a string.
- The member's computer shows its fingerprint only right after joining; it is not stored (a re-paste restarts).
- Settle what the relay sends by reading the relay source, never by reviewer majority (round 17 vs round 22).

## Weakest premise
That a person compares the fingerprint read aloud or sent by the member with the one on the admin's screen. The
inviter's check (kept code) covers a swapped key only on the inviting admin's computer; a second admin relies on
the comparison.
Switch-on check (round 13): when the member's computer refuses the bytes start returned, the request it just started
stays open at Kosmos+ unsigned until it lapses or a right invite replaces it. Nothing is enrolled.
Switch-on check (round 31): if escrowd later refuses the member's key signature, the coordinator clears it, and the
member's fresh paste starts a new entry that drops both admins' approvals; neither screen says so yet.
Switch-on check (round 33): an older tunnel or one lacking the route reports "did not answer" for a call that was
never sent, so the start path's unsure sentence can show then; confirm every member computer's tunnel first.

## Open from round 40 (NITs, decided here)
- 2b round 2: a sign 409 is read as paste again; one of the relay's three sign 409s is "no longer in the company",
  which the tunnel carries only as words. Kept: the next paste's start names it (notInCompany), nothing is enrolled,
  and it needs a member removed between start and their signature completing the set.
- An unsure sign answer returns no fingerprint. Kept: nothing says the key arrived, so no key to compare is shown.
- own_lineage on sign says try again (notSent). Kept for now: the sign route's refusal of the calling computer is
  rarer than start's, which already says allow it; revisit if a review names a real case.

## Copy Josh has not seen
SAY.sent "up to 30 minutes", the own_lineage and busy sentences, and the round 40 emailChanged sentence are Mona
Lisa's copy.
