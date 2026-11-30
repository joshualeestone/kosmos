# Plan: undoino (kosmos#9435, kosmos#9437)

Cause (one for both cards): an NTFS file id past 2^53 rounds as a JS number (#7229's class), so two files can share st.ino on Windows.

1. undo.js credentialVerdict: compare exact (bigint) ids; keep, plan and apply pass bigint stats. Done.
2. sendertoken.test.js (two arms) and sendertoken.prune-ended-5208.test.js: read bigint ids. Done.
3. engine/undo.ino-9435.test.js: Windows colliding-pair arm, hard-link arms (bigint and number stat), source pin; mutations measured. Done.
4. Blind review 1 (0 BLOCKER, 1 WARNING fixed), full validation, proof, PR, merge, close both cards.
