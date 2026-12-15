# wincut-11119: a cut reply is a "maybe" that names its check, on Windows and the Mac

Card: kosmos#11119 (follow-up to #11114). Stacked on `replystatus-11114` (PR #11120), which adds the check sentence; rebased onto main once #11120 merges.

## What was wrong
- Windows: a `kosmos reply` whose connection dropped after the request went (a reset, not refused, not timed out) went to `ctx.unreachable('keep that')`, which says "We could not reach Kosmos to keep that. Is it running at ...?": the wrong question after a write that may have landed, and no check named.
- Mac: the same cut answer named the check (#11114) but exited 1, while a timeout exits 3 ("maybe", kosmos#9243). A job that retries on exit 1 resends a reply that may have landed.

## Changes
1. `tools/windows/kosmos-cli.js`, cmd reply: after the timeout line, any failure that is not `notConnected` (the connection was made, so the request went) is a maybe: exit 3, "Kosmos did not answer, so we cannot tell whether it kept that reply. It may still have happened: <replyCheck(sentAt)>" (it claims nothing about whether Kosmos is running, since an unrecognised failure shape also lands here), and a piped reply keeps its copy with the maybe wording (`keepPipedCopy(ctx, text, true)`). Refused, not proven, or never connected still go to `ctx.unreachable` (nothing was sent).
2. `install/kosmos`, cmd_reply: a cut answer (curl 18/52/56) exits 3; anything else not sent still exits 1.

The copy line comes first on Windows and after the sentence on the Mac, as each CLI's msg already does; the tests match each line on its own.

The Windows header comment listed a timeout on msg, reply or task message as a Mac/Windows difference. msg and reply now exit 3 on both; a task message with no send id still exits 1 on the Mac (install/kosmos's cmd_task message, `say_unreached ... ; exit 1` when `_sid` is empty) and 3 on Windows, so the header names it, and nothing wider: a general sentence about which failures count as a maybe was wrong for some verb in each review round (Windows report, react, a task message with no send id and an unretried post still say "Is it running?" after a reset; #11123).

## Decision: exit 3 on the Mac too
The card asked to decide. The line itself says "do not send it again", and msg and the reply timeout already exit 3 on both CLIs (kosmos#9243), so exit 1 contradicted the words for any script that reads the code. Nothing in the repo checks for the old 1 on this path except the #11114 test, which now expects 3. Not every maybe is 3 yet: the Mac's post exits 1 after a cut answer and a failed second ask (#11122).

## Tests
- `tools.windows-kosmos-cli-reply-stdin-4582.test.js`: a reset after the request (ECONNRESET as fetch's cause) gives exit 3, the check sentence with matching times, no "Is it running", and the piped copy saved. The existing refused arm stays exit 1 (the control). Its `takeSaved` helper now drops the comma the maybe wording puts after the path.
- A CONTROL arm: ENOTFOUND (connect-phase, not a refusal) stays exit 1 with a not-sent copy, so `!r.notConnected` turned into msg's `!r.refused` fails it.
- An arm for a failure with no cause code at all: exit 3 with the maybe copy, the weakest premise below, pinned.
- `cli.busy-health-4466.test.js`, the `replycut` board: exit 3.
- Mutants: the Windows branch disabled fails the new test; the Mac back at exit 1 fails the replycut test.
- Neighbouring Windows CLI tests (busy-4466, refused-6970, reply-file-6726, 570, verbs, verbs-parity): 163 pass, 0 fail.

## Weakest premise
That `notConnected` is false only when the request went. call() sets it for the connect-phase codes, every refused shape and every not-proven refusal (#4373 part B, #6970, #1765). A failure shape fetch reports that is none of those (an unknown cause code before connecting) would now read as a maybe rather than "could not reach". That errs toward "do not send it again, check first", the safer side for a write.

## Left after the review rounds
The Mac counts only curl 28, 18, 52 and 56 as a maybe on a write; Windows counts any failure not shown to be before the request went. Raised in the eighth and last round, with no blocker open; #11125. Also #11122 (Mac post) and #11123 (Windows report, react and others).
