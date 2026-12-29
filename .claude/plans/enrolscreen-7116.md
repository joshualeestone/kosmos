# enrolscreen-7116: the Mac app's two-admin device-key enrolment screen (kosmos#7116 step 2), slice 1

Assigned by Splinter 12-29 13:27; owner of step 2 end to end per the ruling in engine/enrolsign.js and Kitty's
#7116 comment 8196803158.

## Finished looks like
On a Mac holding this company's admin key (made for the signed-in email), with KOSMOS_ORG_DEVKEY_ENROL=1 in the board's
environment, Settings, Kosmos+ lists the computers waiting for an admin to add their key to the company's device-key
history, each with its key's fingerprint (four groups of 8, as the member's computer shows it), whether this computer
checked the invite, and how many admins have approved. Approve signs that one entry with Touch ID or the computer's
password (enrolsign.approveAndSend) after reading the list again and finding it unchanged. With the switch off (the
default), the route answers as if nothing waits and asks Kosmos+ nothing, so nothing reaches a person until Josh's
switch-on. Tested both arms (switch off: nothing asked; on: list, approve, changed entry refused, refused entry never
signed).

## Slices
1. (this branch) engine/devkeyapprove.js, /api/org/devkeys, the Settings block. Dark behind KOSMOS_ORG_DEVKEY_ENROL.
2. (next) making a computer's invite code on the admin's Mac (enrolsign.keepJoinCode) for a current member, and the
   member's Mac pasting it to start (enrolsign.startAndSign). Needs a Mac-signed admin route listing members with their
   account ids (relay), since the code is kept by (company, member account id).
3. (relay, small) devkey-enrol/pending carries each entry's email, as handover/pending does (coordinator's word, shown
   as such). Slice 1 reads it when present and says "A member's computer" when not.
   Measured 12-29 on relay main: the only member list with emails is the console's session route (org.rs ~1871),
   which names no account id, so slice 2 also needs a Mac-signed, admin-only route answering [{ member (account id),
   email }]. If the coordinator lies in that mapping, the code is kept under the wrong id and the real member's entry
   is refused at the inviter's check ("its join code is not on this computer"): a denial, never a wrong key enrolled,
   because only the person the admin sent the code to can make a matching joinTag.

## Decisions
- The page never receives `prepared` or raw bytes: only shown fields and the challenge (seadmin's SHA-256 of the bytes).
  Approve sends back { id, challenge, inviterChecked }; the board reads the queue again and signs only when that id is
  still listed, not refused, for this computer's company, with the same challenge and invite flag. (Round 1 W1: the
  fingerprint alone does not cover the inviter, code hash or nonce, so it was not enough.)
- Mirrors /api/org/handovers (screen only, sibling reads refused, one approval at a time, step-up from remote).
- Rejected: putting the screen in the coordinator console. The approving admin signs with their Mac's Enclave key, so
  the approval must happen on their own Mac (Kitty's comment 8196803158; design answer (a), 7021xxxx 11-19 20:43).
- Weakest premise: that the key's fingerprint is enough for a person to approve. The email is Kosmos+'s word and the
  row says so ("as Kosmos+ names it"); with no email it says "A member's computer". The member's own computer shows its
  fingerprint only from slice 2, which must ship before the switch is turned on (the switch stays off till then).

## Review
- Round 1 (opus, blind): 0 blockers, 7 warnings, 5 nits. Taken: W1 (challenge), W2 (company), W3 (email as Kosmos+'s
  word), W4 (already enrolled), W5 (exact sentences), W6 (switch-off GET measured with a real key record; other-email
  case tested), W7 (gone sentence true for an admin who already approved), N2 ("Its key"), N3 ("request"), N4 (unused
  fields dropped), N1 (only signing failures say press again). N5 left: slice 2 adds the member's screen before switch-on.
- Round 2 (sonnet, blind): 0 blockers, 4 warnings, 9 nits. Taken: W1 (only a plain email address is shown, else "A
  member's computer"), W2 (the unusual-characters line names the request, not the email), W3 (no readable answer says
  "may have arrived"), W4 (route test stubs `rows` with a prepared object and deepEquals the answer; the computer
  approval is proven to hold the shared guard, with a mutant), nits: duplicate ids show nothing, the waiting sentence
  covers the member's signature too, the approval count is Kosmos+'s word. Left, with reasons: every signing failure
  says press again (as handoversign; the key-file cases are rare and pressing again is harmless); a local agent can
  forge sec-fetch-site and raise a Touch ID prompt (as every screen-only route; presence is the last defence, known);
  buttons rebuilt per paint (as hand-overs); otherAccount stubbed to a constant (its own tests cover it); the browser
  check calls plusDevkeysMaybe directly (as the hand-over check).
- Round 3 (opus, blind): 0 blockers, 2 warnings, 7 nits. Taken: W1 (enrolsign keeps the refusal's status; a 404, the
  routes off on that coordinator, or org_not_admin is an empty list, not a line every minute), W2 ("Invited by <admin>"
  from the signed bytes, escaped by shownFields, when it is not this computer's own invite), nits 1 (signatures counted
  across every fake), 3 (a re-invite has its own sentence), 4 ("its join code" reads "that invite"). Left: nit 2 (a send
  that never left also says "may have arrived": true enough, and the next read settles it), 5 (duplicate check after
  this admin's own rows are dropped: denial only), 6 (the intro's wording waits for slice 2's member screen), 7 (leaving
  the view mid Touch ID drops the answer, as hand-overs).
- Round 4 (sonnet, blind): 0 blockers, 3 warnings, 3 nits, all taken. W1: "Invited by" only for a plain address, and a
  non-address inviter id marks the row unusual. W2: a post refused with no code is read by its status (404 gone, 429
  busy, other 4xx "refused, nothing changed"); "may have arrived" is kept for no status or 5xx. W3: a kept refusal reads
  the list again, and when Kosmos+ kept this admin's signature says that the computer or the other admin must approve
  again. Nits: org_not_member and org_unpaid list nothing; the noHelper mapping is tested through the real enrolsign;
  the inviter's missing code reads "you sent this invite from another computer, or it is no longer saved here".
- Round 5 (opus, blind): 0 blockers, 1 warning, 3 nits. W1 taken: on a thrown post refusal the status decides (401 and
  403 with a code are "refused, nothing changed", since the coordinator answers a refusal that ends or keeps an entry
  with a 2xx); enrolsign's `ended` is used only when no status came back. Nits 1 (an apostrophe is allowed in an
  address) and 2 (the kept-refusal line is neutral) taken; nit 3 left (the 409 "has ended" says nothing changed: as
  round 3's nit 2, the next read settles it).
- Round 6 (sonnet, blind): 0 blockers, 1 warning, 2 nits. W1 taken: the page keeps rows in the order first shown (new
  ones last) and a row whose request changed since it was first shown says "This request changed since it was first
  shown. Check its key again before approving", so a minute's read cannot slip a different request under the button
  unnoticed (the board still signs only the challenge the page sent). Nit 2 taken: a 404 after Touch ID has its own
  sentence. Nit 1 left: with no email every row reads "A member's computer"; the key line tells rows apart, and slice 3
  sends the email.
- Round 7 (opus, blind): 0 blockers, 2 warnings, 3 nits. W1 taken: when escrowd names this admin's own signature as
  refused (`admin`, top level or under `answer`), the screen says to ask another admin, not "try again". W2 taken: an
  unknown answer reads the list again, and when the computer left this admin's list says it may have to start again from
  its own Kosmos. Nit 2 taken (aria label lower case). Left: nit 1 (the changed line stays while the view lives: it
  is true, and a person who re-checked can approve with it showing), nit 3 (a 409 for two signatures at once reads
  "refused, look at the list again": the 409s carry no code, so they cannot be told apart, and looking again is safe).
- Round 8 (sonnet, blind, whole branch, last under the cap): 0 blockers, 1 warning, 3 nits. W1 taken (a lost answer no
  longer advises starting again: "It may still need the other approvals"). Nits 2 (README row and check header list
  everything it asserts) and 3 (a doubled comment) taken. Nit 1 left: a row dropped by a minute's read lets the next one
  move up; the one that moves up shows its own key and Approve signs only its own challenge (as hand-overs).
  Converged: no blocker in any round, no warning left untaken.
