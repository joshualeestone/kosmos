---
pre_challenge: true
method: challenge-loop
branch: invitedjoin-11198
diff_hash: 11812cecceb2585eca3755b4583f36166f876109772a04489a238e3623253357
validation: local only (the 89 test files that touch this code 1355/1355; render-memberconnect-10756.js all pass in a real browser); the full suite runs on the PR's CI
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-15T22:54:25Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2
**Converged:** Yes. Round 2 raised no BLOCKER and no WARNING.
**Fixed:** all 3 WARNINGs of round 1 and 3 of its 4 NITs on this side | **Accepted:** the rest, below | **Asked:** 0

After round 2 only a browser-check assertion was added (Join can be pressed again after a refusal); no product code.

Planted faults: 15. 14 are caught, one of them by that added assertion. The last, the Join button's own wrapping style,
stayed green because the block round it already wraps a long name.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 5 NITs (some on the server's branch)
- [WARNING] an invite already used on another computer was answered "ask for a new one" --> FIXED (33d7711285): the membership is asked for and the move offered; M16
- [WARNING] a spent invite came back after a join made another way and a Leave --> FIXED (33d7711285); M17
- [WARNING] refusals spoke of a code the person never had, and hid why a join was undone --> FIXED (33d7711285): INVITE_SAY
- [NIT] Cancel was undone when one of the dismissed invites ended --> FIXED (33d7711285)
- [NIT] the company's name was not isolated for right-to-left text --> FIXED (33d7711285)
- [NIT] a comment sat on the wrong line --> FIXED (33d7711285)
- [NIT] at most five invites are offered, newest first --> ACCEPTED: the emailed code still joins

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
- [NIT] a sign-out between the preview and the join is not noticed by the page --> ACCEPTED: the server refuses another account's invite
- [NIT] after an unclear answer the invite stays hidden up to 10 minutes --> ACCEPTED: the engine asks again itself
- [NIT] the code box takes an invite's id too --> ACCEPTED: the server takes only the caller's own invites, and the ticket still applies
