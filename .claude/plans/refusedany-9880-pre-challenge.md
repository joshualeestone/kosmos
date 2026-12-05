---
pre_challenge: true
method: challenge-loop
branch: refusedany-9880
diff_hash: edb6075952c57fae6fe931e3a85ba944da7c22fc2ec467cb9edf5a380db5e4ac
validation: passed
subdir_audit: passed
timestamp: 2026-12-04T15:02:51Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes, by my call at round 4. Round 1 found nothing above MINOR. A measurement then changed the code,
and rounds 2 to 4 each found one or two MAJOR on the new code, all taken or decided and stated. Round 4's MAJOR was
reasoned, not a defect to fix: it is a choice between two imperfect outcomes, written in the plan with what would
change it. No round found a BLOCKER.
**Fixed:** the fields grok really sends on a failed turn are read (measured: `error` and `errorDetails`, not the
`reason` its hooks doc names); the card gets only grok's short code, never the provider's sentence; a `Stop` whose
last words are grok's own failure line is the same block, not an idle; that line is matched through leading white
space and without the space after the colon; an empty camelCase last-words field no longer hides the snake_case one.

Final run, through queued-heavy, on df0f0cd5dc (the head adds only this proof): the validation helper, 73 test
files, 625 passed, 0 failed.

**Mutations, run, each red:** round 1: the event mapped back to idle; an unknown kind in `on`; the hook not passing
`on` and owner to the body. After the measurement: the read of the measured shape against the first version. Round
3: four. Round 4: seven. Each is named in its commit's message or the plan's Review section.

**Measured:** one headless grok turn (grok 1.0.77) in a scratch grok home with a made-up API key. `StopFailure`
fires on the refused turn and carries `error` and `errorDetails`. The recorded payloads are no longer on disk (my
own later attempt emptied the file); the plan writes out the shape.

**Not measured:** a live interactive pane, which is how Kosmos runs a Grok agent on a Mac or Linux; a signed-in
account that is refused (Kosmos's record lists a Grok sign-in on the computer this was built on; it was not used);
whether the `Stop` that follows a failure carries grok's failure line; Windows, where the block most likely clears
itself as the headless process exits. The reviewers' reading of the board's other rules was by reading, not run.

### Per-Iteration Breakdown

#### Iteration 1
**New findings:** nothing above MINOR
- MINOR: room posts held during a failed turn are no longer flushed at its end --> LEFT: the same as Claude; said in the plan
- MINOR: unaddressed room posts are typed into a failing Grok agent instead of held --> LEFT: the same as Claude; said in the plan
- MINOR: a failed turn no longer ends a turn for the repeating-tool-failure count --> LEFT: said in the plan
- MINOR: three stale comments in the bridge --> FIXED (two reworded; the third still holds)
- MINOR: the route's mapping of `text` to the report's words is not pinned for this body; the two residuals have no test --> LEFT: said in the plan
- MINOR: the plan understated that a failed-turn block takes a person's question off the card --> FIXED in the plan

#### Iteration 2
**New findings:** 2 MAJOR (on the code as changed by the measurement)
- MAJOR: the recorded payloads were gone from disk, so the measured shape could not be checked by anyone else --> FIXED: written out in the plan, with what is still on disk
- MAJOR: the measured order (a `Stop` after the failure as the process exits) means the block clears itself where every turn is a headless process (Windows) --> STATED in the plan, not changed: no worse than before this change
- Also taken: the provider's sentence is no longer printed on the card, only a plain lower-case code from `error` or `reason`; that closes the control-character and long-text points

#### Iteration 3
**New findings:** 1 MAJOR
- MAJOR: a `Stop` whose last words are grok's failure line was reported as an idle with those words, so the sentence reached the card and the block cleared a moment after it was set --> FIXED: such a `Stop` is the same block, with no code; four mutations red
- Also taken: a test value shaped like a code in `errorDetails`; the read order when both fields are codes; an assertion that could not fail replaced by ones on the `Stop` path
- STATED, not changed: every failed turn is filed as `api_error`, a kind the next completed turn clears

#### Iteration 4
**New findings:** 1 MAJOR (reasoned)
- MAJOR: where a `Stop` with the failure line follows the `StopFailure`, the second block replaces the first and the card loses the short code while keeping the state --> DECIDED and stated: kept the block (a right state without its detail is better than a wrong state); the plan says what would change this
- MINOR: the failure line was missed with leading white space or without the space after the colon, and each miss printed the sentence --> FIXED
- MINOR: an empty camelCase last-words field hid the snake_case one --> FIXED
- LEFT, stated in the plan, in the unsafe direction: text before the line, another capitalisation, a grok that words the line differently; each prints the sentence as an idle, as before round 3
- Seven mutations red. The loop stops here by my call: the round 4 changes are a pattern and a fallback, each with a mutation that fails.
