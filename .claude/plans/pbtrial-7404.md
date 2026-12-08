# pbtrial-7404 (kosmos, board side): personal backup at no charge for a trial list

Card: kosmos#7404. Splinter's GO, 12-08 11:19: the coordinator account allowlist and the no-charge preview, each behind
its switch, reviewed, and a drill run end to end on a TEST account with a restore onto a second test computer.
NOT in scope (Josh's): turning it on for his board, and a bucket in a real cloud account for his data.

## Steps (done)
1. engine/personalbackupoffer.js: KOSMOS_PERSONAL_BACKUP_COMPLIMENTARY=1 with no price offers no charge.
2. engine/personalbackup.js: preview binds a no-charge screen to Kosmos+ answering complimentary with no plans and no
   price; a priced screen never goes on under a complimentary answer; bindAndKey refuses a ticket whose offer changed.
3. server.js: the gate takes price OR no charge; complimentary passes to the page (KEEP).
4. web/index.html: "may be at no charge" before Kosmos+ answers; "confirmed" only on the words view for the ticket.
5. tools/personalbackup-drill-7404.js: the end-to-end drill (fake bucket by default; FEDPROOF_REAL_BUCKET=1 for the
   TEST bucket, Ice Cream Kitty), held to the shared harness helpers by tools.fedproof-helpers-in-sync-6287.
6. Tests for every refusal and the copy, each red under a mutant.

## Paired change
kosmos-relay pbtrial-7404: KOSMOS_PERSONAL_BACKUP_ACCOUNTS + KOSMOS_PERSONAL_BACKUP_TRIAL_GB, the complimentary answer,
the trial allowance in org status, a 409 at checkout. Pushed through the Mortals gate after the 0.8.53 cut.

## Weakest premise
That the relay half lands. Without it a no-charge board refuses every press (safe; the trial does nothing).
