# agylock-9491: agy's trust lock waits out Windows' pending delete (kosmos#9491)

**Done means:** on Windows, an Antigravity agent whose lock create is refused while another start's lock delete is pending waits and records its folder, instead of going on untrusted to agy's "trust this folder?" prompt. Off Windows nothing changes. A folder that really refuses is still answered with its code, within 500 ms.

**Seen:** Ice Cream Kitty, PR #9489 windows shard 1: 7 of 8 folders recorded, all children exit 0, the reason thrown away by the test.

**Measured, first run** (hosted Windows, node 26.13.1, run 46488914033, 8 processes, main and the fix alternating): `openSync` of the lock answered EPERM. main met it once and lost that folder; the fix met it 6 times and lost none. No refusal of the unlink, the rename, a read or a stat was seen in either arm, and no folder reported trusted was missing. Once is too few for main; the longer run is below.

**The change:** `engine/agytrust.js` lock(): on win32, EPERM, EACCES and EBUSY from the create are waited out for an unbroken run of 500 ms, inside the existing 5 s deadline. The set and the bound are `engine/lockmkdir.js`'s (#9464), now exported, so there is no third list.

**Rejected:** using mkdirPastPendingDelete: this lock is a file holding its owner's token, not a folder.

**The test** prints what the children said when a folder is missing.

**Weakest premise:** only EPERM was seen; EACCES and EBUSY are the same Windows refusal, unmeasured. The runner is Windows Server as admin. A failed unlink at release was not seen, and its swallowed error is unchanged.
