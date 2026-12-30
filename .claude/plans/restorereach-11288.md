# restorereach-11288: a member the backfill did not reach is told so in plain words

Card: kosmos#11288 (company member restore). Decision: #11288 comment 8211210471 (call (a): restore for the first companies after
the operator backfill in deploy/escrowd.md, kosmos-relay#1166).

## Finished looks like
A person who chooses a company backup that no listed device key covers reads a sentence that says what happened and who to
ask, not the engine's internal line. Both refusal tests pin the new words, and the old words fail them.

## Change
- `engine/restorerun.js`: the refusal for "no device key of this member was valid when this backup was recorded" becomes
  NOT_LISTED: "Kosmos cannot restore this backup: the computer that made it was not on your company's list when the backup
  was made. To ask about it, write to hello@installkosmos.com."
  Not "ask your admin" (review round 1): an enrolment is dated when it happens (devkeyhist keyAt), so no admin can make an
  older backup restorable; only Kosmos's operator backfill can, and a revoked key is never listed again. "Your company's
  list" is the #7116 screens' own word for it.
- `engine/restorerun-5536.test.js`, `engine/companyrestore-11288.test.js`: their pins follow the new words; the 11288 table gains the case this is for, a key enrolled only after the backup.

## Who sees it
Only company restore. `engine/companyrestore.js` opens() returns restorerun's reason as-is and `engine/personalrestore.js`
restoreRow refuses with it. Personal restore passes `trust: 'member-proof'` and never reaches this line. Company restore is
dark in production until Josh switches it on.

## Rejected
- Rewording every restorerun refusal: a wider copy pass, not needed for (a). Follow-up.
- A console line naming which members a restore can reach: the larger half of (a), relay work. Follow-up on #11288.

## Weakest premise
That the two cases this line covers (a key never on the list, and one revoked before the backup) are both fairly "not on
your company's list at the time". A revoked key was on the list once; "at the time" is what keeps it true.

## What would change my mind
If a person can reach this refusal for a backup made after their computer was listed (a clock or history bug), the
sentence would blame the list wrongly. The history check that decides it is devkeyhist.keyAt; not changed here.

## Follow-ups (review round 1 NITs, not fixed here)
- Clock skew: granted_at is the coordinator's clock and an enrol's at is escrowd's; a computer enrolled seconds before its
  first backup could be refused with this sentence. Behaviour predates this branch.
- personalrestore.js restoreRow appends ". An empty Kosmos ..." to a reason; NOT_LISTED ends in a full stop. Unreachable:
  prove() runs the same check before any Kosmos is made.
