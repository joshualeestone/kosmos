---
pre_challenge: true
method: challenge-loop
branch: exportbutton-10088
diff_hash: 2a09229548e52a83cb7a7d569abf7e7273ec57b5e44582830d3830fc01b69fb7
validation: passed
subdir_audit: passed
timestamp: 2026-12-07T14:23:28Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped at the fleet's 8-round review cap (Splinter's usage rule of 2026-10-22: past 8 rounds only for a BLOCKER). Round 8 found no BLOCKER. Its WARNING was a regression made in round 7, so the round-7 change was taken back (437889a76f) rather than new logic written unreviewed. Its NIT is stated below.
**Fixed:** every BLOCKER and WARNING from rounds 1 to 8 | **Deferred:** 3 NITs, each stated | **Asked (awaiting user):** 0
**Scope:** what this branch adds on top of exportdata-10088 (PR #10136), reviewed as git diff origin/exportdata-10088...HEAD.
**Design review:** Mona Lisa, two rounds on kosmos#10088, yes.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
- [WARNING] Safari before 16.4 sends no Sec-Fetch-Site, so the look refused a working download --> FIXED (b799719169, x-kosmos-page: export on the page's two reads)
- [WARNING] a remote sign-in refusal reaching the download navigation was a JSON body to save --> FIXED (b799719169, empty 204)
- [NIT] a modified click asked the board; the button was not described by its lines --> FIXED (b799719169)

#### Iteration 2
**Reviewer model:** opus
- [WARNING] the keyed 204 arm was untested --> FIXED (37aacd2dd9)
- [WARNING] the wait line outlived the wait --> FIXED (37aacd2dd9)
- [WARNING] a press refused as busy said nothing --> FIXED (37aacd2dd9, the look says busy)
- [WARNING] three races untested --> FIXED (37aacd2dd9, three tests)
- [NIT] x6: a failed read after a refusal, focus on hide, GB switch and no files, disabled look, exact gate code, copy --> FIXED (37aacd2dd9); "every visit walks the folders" stated in the plan

#### Iteration 3
**Reviewer model:** sonnet
- [WARNING] the 3 s busy clock failed both ways --> FIXED (b8e2be3935, one ticket per click)
- [WARNING] the Mac app's save watch (#8120) was ignored --> FIXED (b8e2be3935, dlWatch)
- [WARNING] a lost page mark showed a wrong refusal --> FIXED (b8e2be3935)
- [NIT] x3: a dead DL_KEY_REQS term, a walk while busy, a weak control --> FIXED (b8e2be3935)

#### Iteration 4
**Reviewer model:** opus
- [BLOCKER] the Mac app's own download at this computer carries no Sec-Fetch-* and was refused --> FIXED (33bdd9b991, the download refuses an agent token and other sites, not a missing header; decision and weakest premise in the plan)
- [NIT] x2: the app's Saved dimmed; a refused click's late look --> FIXED (33bdd9b991)

#### Iteration 5
**Reviewer model:** sonnet
- [NIT] x5: dead state, a dead look term, a code-less 403 swallowed too widely, a hover rule --> FIXED (6e18b3a20f); the look-after-another-ended window --> stated in a comment

#### Iteration 6
**Reviewer model:** opus
- [WARNING] the Mac app showed its own alert over the row on a refused download --> FIXED (ad9aae773a, empty 204)
- [WARNING] the gate read stricter than it was --> FIXED (ad9aae773a, written plainly)
- [CONVENTION] the plan and a test title named the old mechanism --> FIXED (ad9aae773a)
- [NIT] x2: the new look's hover; the app over Kosmos+ at the gate --> FIXED (ad9aae773a)

#### Iteration 7
**Reviewer model:** sonnet
- [WARNING] no Sec-Fetch-Site leaves only the Referer against a sibling site --> stated in the plan as accepted (it cannot read the zip; the app marking its downloads would close it)
- [WARNING] the empty 204 reached any script --> FIXED (b4ad5852b0, only the page's own addresses)
- [NIT] one refused-ticket slot --> FIXED (b4ad5852b0, 89eeb04031)
- [NIT] two walks per click --> FIXED in b4ad5852b0, taken back in round 8 (see below)
- [NIT] old Safari's key wait shortens the minute --> stated in the plan

#### Iteration 8
**Reviewer model:** opus
- [WARNING] the own-ticket look answered 204 before its download passed its checks --> FIXED by taking back round 7's walk skip (437889a76f); two walks per click is stated in the plan
- [NIT] the kdl-only clause in exportRefuse never decides (every page address carries t) --> left, stated in the commit

### Validation
- Branch tests: web.export-10088.test.js, server.export-10088.test.js, server.download-key-8790.test.js: 40 pass, 0 fail after the last change.
- Mutation checks each round: every new guard has a test that fails when it is removed (about 20 mutants across rounds; one survivor in round 7 led to a fixed test, 89eeb04031).
- Web sweep: 504 web*.test.js files, 4166 pass, 0 fail (after round 6; rounds 7 and 8 changed no page file).
- Design shots: ~/work/design-shots/kosmos-10088/, 12 shots, 0 overflow, 0 errors.

### Rebase after #10136 merged (12-06 04:0x CST)
The base half (#10136) merged into main, so the branch was rebased onto main. `git range-diff` shows all 15 commits patch-identical (`=`); no code changed. The hash was ce1883d84b491c15 against the stacked base and is now 3ca020224577e3a3 against main.

#### Iteration (post-review change, Splinter 12-07 08:20 rule)
A change made after the review at 06d14ad5ca, reviewed by one blind round (Sonnet, read-only): 06d14ad5ca adds noServiceWorker: true to the two export screens that stub with page.route (the #6206 guard requires it). Reviewer: consumed as the commit says (mobile-shots.js newContext serviceWorkers block), the same as the other stubbing screens; the unstubbed export shot keeps the worker on. [NIT] these two shots no longer exercise the worker-controlled path. Ship: yes.
