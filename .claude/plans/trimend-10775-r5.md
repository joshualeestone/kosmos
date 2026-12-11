# kosmos#10775: a row of thousands of spaces must not slow the board

Finished looks like: reading an agent's screen whose rows end in long runs of blanks costs linear time, not quadratic, in engine/status.js, with every status the board reads unchanged (the wait row, the permission prompt, the codex and gemini readers). A test feeds a long blank run and fails on the old code by time.

Decisions:
- Cut trailing blanks in one pass (trimEnd, trimEndFrame) before any pattern runs, and rewrite the four other patterns review 1 found that backtracked over a blank run.
- Every rewrite has a guard test that fails without it, and the wait row is compared to the old form on the same inputs.
- Stacked on Mona's #10771 (merge order Pete #10772, Mona #10771, then this).
Weakest premise: the time test's bound (it compares to a linear baseline, not a fixed number of ms) could be noisy on a busy runner.
