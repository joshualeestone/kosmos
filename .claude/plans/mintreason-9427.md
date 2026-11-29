# mintreason-9427: the #1782 concurrency test says WHY a child's mint failed

Card: kosmos#9427 (recurrence of #3686 on the hosted Windows runner).

## What was seen
PR #9425, Windows shard 2, run 46307468139: `engine/sendertoken.test.js` "#1782: N CONCURRENT PROCESSES minting
the same agent lose NO token" -> "Error: child mint exited 1". The re-run passed. The branch touched no sender-token
code.

## What the test could not say
A child exits 1 when mint returns not-ok for a reason other than ELOCKBUSY (a write error, which mint reports with
its code; or the file lock's "could not get exclusive access"), or when it throws. stdio was ignored, so the red
named none of these.

## Change (test only)
Each child prints what mint answered (`{ ok, because }`) or what it threw (`{ threw: <code>, message }`). The
parent pipes stdout and stderr and puts them in the error, so the next red reads, for example,
`child mint exited 1: {"ok":false,"because":"we could not keep the token for that agent (EPERM)"}`.
Exit codes are unchanged (0 kept, 3 busy, anything else a failure).

## Measured on this Mac
- 61/61 pass.
- Mutant: mint returns a non-busy failure -> the red reads the child's `because` (EPERM).
- Mutant: mint throws with a code -> the red reads `{"threw":"EBUSY","message":...}`.

## Not done here, and why (handed off)
Deciding whether a Windows EPERM or EBUSY under twelve concurrent processes is contention (refuse, like ELOCKBUSY)
or a real defect needs a Windows run, which the Mac fleet does not have. The next red now names it. The card says
what to look for.

## Weakest premise
That the next Windows red will reproduce at all (it was one in two runs). If it does not, this change only costs a
pipe.

## Review round 1 (opus)
- WARNING: process.exit right after a pipe write can drop that write (pipes are asynchronous on macOS). The child now
  sets process.exitCode and lets stdout drain.
- WARNING, recorded, not fixed here: one Windows branch still names no errno. filelock.js answers a non-EEXIST mkdir
  failure with the fixed "we could not get exclusive access to that agent's tokens" (no err.code). That changes
  operator-visible text, so it is said on the card for whoever takes the Windows half, not changed in this test-only
  branch. The red will at least name that branch.
- NIT taken: a child killed by a signal says which signal.

## Review round 2 (sonnet)
- WARNING, DEFERRED: with exitCode a child exits when its event loop drains, so a future async handle in mint would
  hang it to the test timeout. Today mint and filelock open no timers or handles (the reviewer grepped); the comment
  now says so.
- NITs taken: stdout capped like stderr; the two comments merged.

## Review round 3 (opus)
- WARNING, fixed: one variable (exitCode) carried both the control flow and the result. The child now builds one
  answer and one code in try/catch, and sets exitCode once.
- WARNING, fixed (resolves round 2's deferral): an unref'd 2 s timer bounds the child's wait for its event loop,
  keeping the drain.
- NITs taken: utf8 decoding on both pipes; the redundant reset dropped; a throw reports its first stack frame.
