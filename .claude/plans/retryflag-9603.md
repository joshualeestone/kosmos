# kosmos#9603: retry: false on a thread-route answer that can never clear

## Goal
POST /api/agent/<name>/thread marks every answer that can never succeed if the same request is sent again unchanged
with `retry: false` and a reason, so a retrying listener (homer-listener) can skip it instead of holding its queue.

## Decisions
- Two reasons so a skip never reads as a loss: `because: 'invalid'` (a 4xx body the route will never accept) and
  `because: 'kept'` (200 could_not with duplicateOf: the same words are already kept and still go). Splinter asked for
  the second to have its own reason.
- Only throws the route marks itself (`neverClears`) get false. The catch's default 400 also covers faults that can
  clear, so a bare 400 never means false.
- A body over the upload limit gets no flag: readBody destroys the request, so no answer reaches the sender to
  carry one (review round 1). It shows to a listener as a dropped connection.
- The catch reads `err.neverClears === true`, a marker only neverClears sets, not `err.retry === false`, so a helper
  that one day throws with a retry field of its own cannot be read as invalid (review round 1).
- A bad reply_to is never-clears only when no chose that passes its own check rides with it: chose is dropped
  unless the agent is asking, so the reply_to line may or may not run for the same request (review round 2).
- Both duplicateOf paths answer kept: the first (a copy already kept) and the race (the same words kept by a send in
  flight at once, answered from the final sendJson) (review round 2).
- 'kept' means already queued, do not resend; it does not mean the words can never go. Once the kept copy has
  gone, or anything is said in the thread since, the same words are a new message (keptForTheBox). A listener counts
  'kept' as delivered and must not report it as a loss (review round 3; Splinter asked for the separate reason).
- Too many attachments never clears; an unknown attachment carries no flag, because the route cannot tell it from one still uploading
  (`tooMany: true` on resolveForMessage's refusal).
- Known gaps, left unflagged (the safe direction): the reply_to BAD_THREAD 409 and the retry_of 409s for a message
  sent since or one that is not failed; a plain-text listener sends neither (review round 4).
- Rejected: flagging could_not 200s other than duplicateOf (busy, quiet hours, usage cap can all clear); flagging
  BAD_THREAD (unsure until traced).

## Weakest premise
That messageProblem and storedProblem are pure functions of the text (traced in chat.js 687, 726). If either reads
state, a body refused today could pass later.

## Tests
server.dm-retryflag-9603.test.js: one per never-clears answer, controls (409 unreadable keeps true, 404 and an unknown
attachment carry no false, a plain send has no flag, other words are not answered as kept), duplicateOf end to end.
Mutants: each marked site reverted is red; flagging every bare 400 false is red.
