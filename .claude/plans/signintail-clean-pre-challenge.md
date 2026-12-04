---
pre_challenge: true
method: challenge-loop
branch: signintail-clean
diff_hash: eb1628d84c914b037af4434a5e8c814b9a05b294caf45db5d110235185580efe
validation: passed
subdir_audit: passed
timestamp: 2026-12-04T04:39:01Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2
**Converged:** Yes: round 2 found nothing above MINOR.
**Fixed:** the one MAJOR and the minors taken below; the rest are named as known limits in the plan.

Final validation, through queued-heavy, on be971bda68 (the head adds only this proof): the validation helper, 105 test
files, 1,714 passed, 0 failed. A first run was red on two repository guards (a test that pins one line of
becomeStuck whole, and the rule that a test file loads tmpscope first); both fixed, and no review round read that
last commit.

**Not measured:** no real sign-in on any platform, by instruction.

### Per-Iteration Breakdown

#### Iteration 1
**New findings:** 1 above MINOR
- MAJOR: cleaning the tmux capture cut a wrapped sign-in link short once its code was typed (the code's second half
  is the link's state value) --> FIXED: the capture is answered as it is; the kept lines are cleaned where they are
  stored and where they are answered; a test holds the wrapped link whole after a code is typed
- MINOR: a code shorter than eight characters is not looked for --> LEFT: the existing rule on both platforms
- MINOR: whole pieces only on the tmux side --> LEFT: known limit, said in the plan
- NIT: a source pin that counted calls --> FIXED in iteration 2

#### Iteration 2
**New findings:** nothing above MINOR
- MINOR: a claim about records stored earlier that the code does not keep --> FIXED: the claim is removed and the
  limit is said in the plan
- MINOR: a brittle source pin --> FIXED: it lists the three places a tail is set
- MINOR: a comment that still described cleaning at the capture --> FIXED
- NIT: wording --> FIXED
- Checked and fine: no screen text reaches the stored record or an answer except through the kept lines; nothing
  is called at load before the pieces exist; every caller passes a string or nothing; no change on Windows; the test
  starts no program on any platform.
