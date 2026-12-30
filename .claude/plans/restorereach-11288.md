# restorereach-11288: a member the backfill did not reach is told so in plain words

Card: kosmos#11288 (company member restore). Decision: #11288 comment 8211210471 (call (a): restore for the first companies after
the operator backfill in deploy/escrowd.md, kosmos-relay#1166).

## Finished looks like
A person who chooses a company backup that no listed device key covers reads a sentence that says what happened and who to
ask, not the engine's internal line. Both refusal tests pin the new words, and the old words fail them.

## Change
- `engine/restorerun.js`, two refusals on the history path (exported for callers; the tests pin each as a literal whole sentence on purpose, so a change to the constant also fails them):
  - NOT_LISTED, no key of the member was valid when Kosmos+ recorded the backup (granted_at): "Kosmos cannot restore this
    backup: the computer that made it was not on your company's list when the backup was saved. To ask about it, write to
    hello@installkosmos.com." Replaces "no device key of this member was valid when this backup was recorded".
  - NOT_MATCHED, a listed key existed but none opens the manifest (another of their computers was listed, a wrong member
    key, or a changed signed context such as a wrong week): "Kosmos cannot restore this backup: it could not check that a
    computer on your company's list saved it. To ask about it, write to hello@installkosmos.com." Hedged on purpose (review
    round 2): it is true for every cause that reaches it. Replaces "the backup's manifest does not open under this member's
    device key for that time".
- Not "ask your admin" (review round 1): an enrolment is dated when it happens (devkeyhist keyAt), so no admin can make an
  older backup restorable. "Your company's list" is the wording of the #7116 enrolment screens, which are still in open PRs (#11978, #11979: "join your company's list"), not on main yet. "Saved", not "made" (review round 2):
  the check is at granted_at, up to 8 days after the snapshot.
- Tests: `engine/restorerun-5536.test.js`, `engine/companyrestore-11288.test.js` pin both sentences whole; the 11288 table
  gains the case NOT_LISTED is for, a key enrolled only after the backup.

## Who sees it
Only company restore. `engine/companyrestore.js` opens() returns restorerun's reason as-is and `engine/personalrestore.js`
restoreRow refuses with it. Personal restore passes `trust: 'member-proof'` and never reaches this line. Company restore is
dark in production until Josh switches it on.

## Rejected
- Rewording every restorerun refusal: a wider copy pass, not needed for (a). Follow-up.
- A console line naming which members a restore can reach: the larger half of (a), relay work. Follow-up on #11288.

## Weakest premise
That pointing to hello@installkosmos.com is right for these people. Kosmos can sometimes help (the operator backfill covers
a key not yet in the log), and sometimes cannot (a key enrolled after the backup, or revoked). The sentence only invites the
question; it promises nothing.

## What would change my mind
If a person can reach this refusal for a backup made after their computer was listed (a clock or history bug), the
sentence would blame the list wrongly. The history check that decides it is devkeyhist.keyAt; not changed here.

## Follow-ups (review round 1 NITs, not fixed here)
- Revoked between the snapshot and granted_at, or clock skew: granted_at is the coordinator's clock and an enrol's at is escrowd's; a computer enrolled seconds before its
  first backup could be refused with this sentence. Behaviour predates this branch.
- personalrestore.js restoreRow appends ". An empty Kosmos ..." to a reason; NOT_LISTED ends in a full stop. Unreachable:
  prove() runs the same check before any Kosmos is made.
- NOT_MATCHED is pinned at the restorerun level only; a row in the 11288 table through cr.restoreFiles would pin it where
  the person reads it (review round 3).
