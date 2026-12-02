---
pre_challenge: true
method: challenge-loop
branch: uisplit-9582
diff_hash: d1fd29733c21348bfb35f1dc876b0897a22a30dd6e4c393e4abac3739bba14b8
validation: passed
subdir_audit: passed
timestamp: 2026-12-01T09:13:25Z
iterations: 1
converged: true
---

# Pre-challenge: uisplit-9582 (kosmos#9582)

#### Iteration 1 (blind review, general-purpose, read-only, ran the three shard and uibuild test files and the class printer)

No bugs, no warnings. Checked:
- every lazy class runs once with its count: the whole arm prints 30 classes; --shard 1/2 the 15 in lazyfirst, 2/2 the other 15, no overlap, each keeps its :N count; every lazyfirst name is a real lazy class, and the spaces around each keep the case match exact.
- the UIKit halves are unchanged: first="$earlier" only with --uikit; the halves print as before (7 and 11).
- classes in both arms (SendMovesOnce, UnsentDraft, StopAdding, KeyboardSlide, EndPull) are split by each arm's own list; nothing runs twice or goes missing.
- later uses of $shard and $uikit in ui-sample.sh: want and the per-class check use the cut $classes; skip and allow depend only on $uikit; --build-only still refuses --shard; the result bundle is per run; the print exit comes after the cut.
- workflow: fail-fast off; ui-result and uikit-result names carry strategy.job-index; nothing has needs: ui; concurrency is per ref.
- other references to the old job name: only ui-flaky-count.sh is executed, and it now defaults to the 1/2 job.
- the tests can fail: they print real classes and match the workflow text; the 8453 refusal test was rewritten correctly.

[NIT] the lazyfirst comment named ios.ui-sample-shard-8453.test.js as checking both arms. TAKEN: it names -9582 now (ee501420d6).
[WARNING, checked by me] whether a ruleset requires "ui tests (sample board)" by name: read live, main requires only test, windows and scope.

Control: on main's ui-sample.sh and ios.yml, three of the five new tests go red.

Validation: tools/pre-pr.sh PASSED at 03:13 CST on ee501420d6 (66 test files and the gates, 487 passed, 0 failed).
Converged at iteration 1.
