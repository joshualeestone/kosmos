# agylock-9491: agy's trust lock waits out Windows' pending delete (kosmos#9491)

**Done means:** on Windows, a create of agy's trust lock refused while another start's lock delete is pending is waited out, instead of the folder going unrecorded. Off Windows nothing changes. A folder that really refuses is still answered with its code, in about 500 ms.

**Who meets it:** today, the required Windows check, which goes red on unrelated PRs. In the shipped Windows path each agent has its own agy home (`engine/win32agy.js` agentHome), so two agents do not share this lock; one agent's starts overlapping would. Many agents on one home is the Mac path, where this refusal does not happen. The card first said a person's agent could be left untrusted: that was read from this file alone and is corrected there.

**Seen:** Ice Cream Kitty, PR #9489 windows shard 1: 7 of 8 folders recorded, all children exit 0, the reason thrown away by the test.

**Measured, first run** (hosted Windows, node 26.13.1, run 46488914033, 8 processes, main and the fix alternating): `openSync` of the lock answered EPERM. main met it once and lost that folder; the fix met it 6 times and lost none. No refusal of the unlink, the rename, a read or a stat was seen in either arm, and no folder reported trusted was missing. Once is too few for main; the longer run is below.

**The change:** `engine/agytrust.js` lock(): on win32, EPERM, EACCES and EBUSY from the create are waited out for an unbroken run of 500 ms, inside the existing 5 s deadline. The set and the bound are `engine/lockmkdir.js`'s (#9464), now exported, so there is no third list.

**Rejected:** using mkdirPastPendingDelete: this lock is a file holding its owner's token, not a folder.

**The test** prints what the children said when a folder is missing.

**Weakest premise:** only EPERM was seen; EACCES and EBUSY are the same Windows refusal, unmeasured. The runner is Windows Server as admin. A failed unlink at release was not seen, and its swallowed error is unchanged.
