# toldwhy-12073 (kosmos#12073)

From the 12-31 feedback triage: an agent followed the hold advice (`kosmos task told <p> <n>`, no words) on a task
that does not repeat and was refused with setTold's "that task does not repeat; what the person was told is kept for
a repeating check", so the advice looked broken.

## Cause
server.js's told route sent a non-repeating task to holdtold.markTold only when it was a for-you hold. When it was
not (hold cleared or answered since the advice, an outside wait, another agent's hold, no hold) the request fell
through to tasks.setTold, whose only refusal is about repeating tasks.

## Change
The gate also takes a non-repeating task when NO words were sent (`body.value === undefined`): that is the hold
advice's form, and such a task can only mean the hold, so markTold answers with its real reason ("this task is not on
hold waiting on your person", "you hold no open part of this task", ...). With words, a non-repeating task that is not
a for-you hold keeps setTold's answer: words mean a repeating task's reading (server.task-told-5836.test.js pins it).
The person's screen path and repeating tasks are unchanged.

## Rejected
- Every non-repeating task to markTold: broke #5836's words-on-a-one-off refusal (caught by the told test set).
- Rewording setTold's refusal: it is right for its own meaning; the wrong part was reaching it.

## Tests
server.holdtold-mark-11853.test.js: not on hold, an outside wait (409 not on hold waiting on your person), another
agent's for-you hold (403 no open part), missing task; nothing marked. Mutation (old gate): red with exactly the
reported refusal. All 32 told-related test files: 616 pass, 1 skipped, 0 fail.
