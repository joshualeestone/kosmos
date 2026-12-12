---
pre_challenge: true
method: challenge-loop
branch: iosownjob-10851
diff_hash: 96a07bc207331e5bac6353bd6e75a67c3ba40c0264d69adf8d48707e3e950a3a
validation: passed (rebased onto main 70269a3b28 after #10833 merged as #10884, clean; tools/pre-pr.sh 00:21 CST 12-12: 68 test files and the gates, rc 0, after adding the #9104 tmpscope line its guard asked for; iPhone room logic suite 1352 of 1352; engine ownjob tests 11 of 11)
subdir_audit: passed (no subdir CLAUDE.md changed)
timestamp: 2026-12-12T06:22:28Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2 blind reviews (Opus, then Sonnet), one reviewer at a time.
**Converged:** Yes. Neither round raised a BLOCKER; round 2's warning was taken.

Origin column: not looked up per finding, so every row counts as BRANCH, the fail-safe value.

#### Iteration 1 (Opus)
FIXED in 8389bde03d; details in .claude/plans/iosownjob-10851.md.

#### Iteration 2 (Sonnet)
FIXED in the commit before this proof; converged.

### Final Ledger

| Round | Finding | Outcome |
|---|---|---|
| 1 | [WARNING] "See the full instructions" with no button style made the whole row open the full editor | FIXED, borderless |
| 1 | [WARNING] nothing held the cases file to the engine | FIXED, engine/ownjob-10851.test.js |
| 1 | [WARNING] Character-based withJob differs from the engine on CRLF | FIXED, Unicode scalars; three cases added |
| 1 | [NIT] a JSON 1 also read as true | FIXED, CFBoolean only |
| 1 | [NIT] no reset on role change, unlike the desktop | KEPT, recorded in the plan (nothing leaks, words kept) |
| 1 | [NIT] openFull drops jobWords when the full text was already changed | FIXED, comment: cannot happen while the short box shows |
| 1 | [NIT] trim differs from JS on BOM and U+0085 | KEPT, the engine refuses with its own sentence |
| 2 | [WARNING] own.job read live: a re-read catalogue could flip the box mid-flow | FIXED, a read catalogue is kept |
| 2 | [NIT] Swift tie matched by a loose substring | FIXED, exact |
| 2 | [NIT] full text not neutralised on the phone | KEPT, as the desktop; the board neutralises job |
| 2 | [NIT] swarm with own | KEPT, create takes job for own whatever the kind |
| 2 | [NIT] trim mismatch | KEPT, as round 1 |
