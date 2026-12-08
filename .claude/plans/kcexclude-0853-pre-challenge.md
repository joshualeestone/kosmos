---
pre_challenge: true
method: challenge-loop
branch: kcexclude-0853
diff_hash: 809bdef92a9ea7ae0315a653d92e46b77cab05e4519f13370bab362079b0f64b
validation: passed
subdir_audit: passed
timestamp: 2026-12-08T21:48:19Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4 (Opus, Sonnet, Opus, Sonnet; each blind)
**Converged:** Yes. Round 4 raised no BLOCKER, WARNING or CONVENTION; its three NITs are recorded below.
**Total findings:** 14 (0 BLOCKER, 5 WARNING, 1 CONVENTION, 8 NIT)
**Fixed:** 10 | **Deferred or decided:** 4 | **Asked (awaiting user):** 0

Validation: tools/test-release-detached.sh 0 failures (nine #10228 arms, two controls); yarn test:pre-pr rc 0 (497 pass,
0 fail, on the round-1 head; later rounds changed only the two shell files, each re-run directly). Main's real tree derives
rc 0 with kosmos-kc not demanded. Mutants red: no exclusion (3), no re-demand (1), comment-blind (1), one-line swiftc
regex (1), folder-in-a-variable miss (1), no missing-script refusal (1).

### Per-Iteration Breakdown
- Iteration 1 (opus): [WARNING] the comment claimed the demand returns by itself in 2c, but the bundle walk would refuse a carried kosmos-kc as not in the tree, and the last control passed only because the fixture tree held the binary: FIXED (comment says what 2c must change; arm pins the refusal). [WARNING] bare substring re-arm matched comments: FIXED (non-comment line, comment arm). [NIT] derivation status ignored in an arm: FIXED. [NIT] unescaped dot: FIXED.
- Iteration 2 (sonnet): [WARNING] re-arm read one physical swiftc line (wrapped, variable, glob missed): FIXED (any non-comment native-kc/ line, wrapped-variable arm). [WARNING] a missing or renamed build script silently turned the demand off: FIXED (return 2 when native-kc/main.swift exists without it, arm and control). [NIT] header table: FIXED. [NIT] && status: FIXED (if). [NIT] indented comment arm: FIXED.
- Iteration 3 (opus): [WARNING] the native-kc folder in a variable missed the re-arm: FIXED (native-kc or kosmos-kc, arm, mutant red). [CONVENTION] plan out of step: FIXED. [NIT] refusal arm accepted any text: FIXED (pins "not in the tree"). [NIT] stale :114 line reference: FIXED.
- Iteration 4 (sonnet): no BLOCKER, WARNING or CONVENTION. [NIT] ragged comment wrap: DEFERRED (prose only; a reflow changes shipped lines for nothing). [NIT] table parenthetical alignment: DEFERRED (same). [NIT] a "#" earlier on a build line hides the name: DECIDED, the plan's weakest premise (rare, and 2c's own tests catch it).

### Weakest premise
The re-demand reads the build script's text; a 2c build that names neither native-kc nor kosmos-kc outside a comment on any line would ship the helper unchecked by the tree check.
