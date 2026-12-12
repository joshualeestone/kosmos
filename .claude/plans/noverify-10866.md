# noverify-10866: the pre-push hook stops offering --no-verify (#10866 follow-up)

Renet Tilley, 12-11 20:03, when the hook was switched on for ~/work/kosmos: the #7192 gate refusal says "skip once
with git push --no-verify". The fleet rule (Splinter, 10-18) is no --no-verify for anyone, and that skip also skips the
#10866 private word check without writing the bypass log that is reviewed.

## The call
The refusal says what to fix (a Browser-check trailer where the gate asks for one) and not to use --no-verify; the
header comment says the same. tools/test-prepush-gates-7192.sh asserts the refusal never offers it.

## Rejected
- A logged skip for the browser-check gates: they refuse only what CI refuses, so a skip only moves the red to CI.

## Weakest premise
That nothing else offers --no-verify. A grep of the worktree found the hook, two test pushes into a throwaway
repo (which skip on purpose and stay), a comparison comment in tools/lib/private-words-push.sh, unrelated test data in
server.task-near-6083.test.js, and older plan files describing the old behaviour.

## Review notes
Rounds 1 and 2 each found the bracketed hint after "Fix it as it says above" untrue for one of the two gates, in
opposite ways. It is deleted rather than reworded a third time: each gate's own refusal already says what to fix.
