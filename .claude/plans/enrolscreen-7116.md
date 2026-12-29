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

## Decisions
- The page never receives `prepared` or raw bytes: only shown fields. Approve sends back { id, fingerprint }; the board
  reads the queue again and signs only when that id is still listed, not refused, and shows the same fingerprint.
- Mirrors /api/org/handovers (screen only, sibling reads refused, one approval at a time, step-up from remote).
- Rejected: putting the screen in the coordinator console. The approving admin signs with their Mac's Enclave key, so
  the approval must happen on their own Mac (Kitty's comment 8196803158; design answer (a), 7021xxxx 11-19 20:43).
- Weakest premise: that `member` (an account id) plus the fingerprint is enough for a person to approve before slice 3
  adds the email. Until then the copy tells the admin to compare the fingerprint with the member's own screen.
