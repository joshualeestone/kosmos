---
pre_challenge: true
method: challenge-loop
branch: slowcomment-12123
diff_hash: 8179c8d097be18c224c94d6231914e7588981c15255a77729438915715ad08f3
validation: passed
subdir_audit: passed
timestamp: 2027-01-01T15:58:00Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3
**Converged:** Yes
**Total findings:** 12 (0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 8 NITs)
**Fixed:** 4 actionable (4 WARNINGs), plus 5 NITs | **Deferred:** 0 actionable | **Asked (awaiting user):** 0

Validation (helper plus subdir audit) passed after every fix commit: 9ad12cacd8, f08d3f3aac, cc84d94671 (hash
8179c8d097be, the hash above).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above (first reviewer pass)
- [WARNING] engine/communityread.js - the sweep line gave read --post without --public, which a company-scoped computer needs for a public post --> FIXED (f08d3f3aac: --public when communityScope names a company; test arm)
- [WARNING] engine/communityread.js - pointing at kosmos community status for the id was unreliable (status lists its newest 20 rows) --> FIXED (f08d3f3aac: the line names up to 3 of the left ids, then "and N more")
- [WARNING] engine/communitynudge-5211.test.js - 300 ms waits in arms that expect an answer could go red on a busy runner --> FIXED (f08d3f3aac: 1.5 s and 10 s there; 300 ms only where the read never answers)
- [NIT] no test ties AUTHOR_WAIT_MS to the route's 4 s --> fixed (f08d3f3aac)
- [NIT] a short wait near the 26 s deadline lost the whole line --> fixed (f08d3f3aac: the route hands min(AUTHOR_WAIT_MS, wait - 500))

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the line's id list was added in iteration 1)
- [WARNING] engine/communityread.js - older posts the REPLIES_OLDER_MAX cap left were not named, and a failed thread alone made the line say one post was left --> FIXED (cc84d94671: pick.waiting past pick.read named; test with 7 active older posts and a failed thread)
- [NIT] an older second record of a post read among the newest was named as left --> fixed (cc84d94671, test)
- [NIT] failed ids could hide behind the 3-id cap --> fixed (cc84d94671: failed first)
- [NIT] plan item 3 quoted the old line --> fixed (cc84d94671)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
- [NIT] unchecked older posts are named in sent order, not with held or saved-place posts first --> kept: a slow profile is the case, and the line is a pointer, not the read; the next read still takes held posts first
- [NIT] posts the profile does not list are never named --> kept: naming them would put the same ids in every read; the existing unlisted note already says so
- [NIT] the company test's fake scope shape differs from the real one ({ company: true, org }) --> kept: truthiness is what the code reads

### Red checks (each fix removed, its test goes red)
- nudge: dropping the kept author; using the full 2.5 s instead of the caller's wait; removing the race (abort only, a read that ignores the signal holds 60 s)
- route: NUDGE_WAIT_MS back to 8000 fails the pin
- sweep: line removed; line always; no --public; older ids dropped; no cap; no cap-left ids; failed ids dropped; read posts not excluded
