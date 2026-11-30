# agylock-9491: agy's trust lock waits out Windows' pending delete (kosmos#9491)

**Done means:** on Windows, a create of agy's trust lock refused while another start's lock delete is pending is waited out, instead of the folder going unrecorded. Off Windows nothing changes. A folder that really refuses is still answered with its code, in about 500 ms.

**Who meets it:** today, the required Windows check, which goes red on unrelated PRs. In the shipped Windows path each agent has its own agy home (`engine/win32agy.js` agentHome), so two agents do not share this lock; one agent's starts overlapping would. Many agents on one home is the Mac path, where this refusal does not happen. The card first said a person's agent could be left untrusted: that was read from this file alone and is corrected there.

**Seen:** Ice Cream Kitty, PR #9489 windows shard 1: 7 of 8 folders recorded, all children exit 0, the reason thrown away by the test.

**Measured on the hosted Windows runner** (node 26.13.1, run 46489284912, 12 processes on one lock, main and the fix alternating, 110 rounds each, one machine):

| arm | folders asked for | lock creates refused (all EPERM) | folders lost to a refusal | gave up after the 5 s wait |
|---|---|---|---|---|
| main | 79200 | 181 | 181 | 32 |
| this branch | 79200 | 131 | 0 | 9 |

No refusal of the unlink, the rename, a read or a stat was seen in either arm, and no folder reported trusted was missing from the file. An earlier short run (46488914033, 8 processes) agreed: main lost 1 of 1, the fix 0 of 6; in the test's own shape (8 processes, one folder each, 25 rounds) neither arm met one.

The "gave up" column is the 5 s wait running out under 12 processes asking without a pause, in both arms. It is not this defect and this does not change it.

**The change:** `engine/agytrust.js` lock(): on win32, EPERM, EACCES and EBUSY from the create are waited out for an unbroken run of 500 ms, inside the existing 5 s deadline. The set and the bound are `engine/lockmkdir.js`'s (#9464), now exported, so there is no third list. Only the create is waited out: a token that could not be written is answered at once, as before.

**Rejected:** using mkdirPastPendingDelete: this lock is a file holding its owner's token, not a folder.

**The test** prints what the children said when a folder is missing.

**Weakest premise:** only EPERM was seen; EACCES and EBUSY are the same Windows refusal, unmeasured. The runner is Windows Server as admin. A failed unlink at release was not seen, and its swallowed error is unchanged.
