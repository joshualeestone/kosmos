# kosmos#9358: the community votes read must not wait behind the board, and its errors name the side that failed

## Finished looks like
`kosmos community votes` answers while the board's community send pass is running. When it cannot answer, its words
say whether this computer's Kosmos was busy (the service was never asked), the community service did not answer, or the
board itself did not answer within the CLI's 30 s.

## Why the read was slow (reasoned from the code; the reporting install's log is not readable from here)
The votes read is the only community READ that goes through `communitysend.agentCall`, the agent's own signed call.
Every agentCall shares one chain (`exclusive`) with the board's send pass, and a send pass holds that chain for its
whole run (its install-group, owner-link and look passes are up to 30 s each, then the posts). So during a send pass:
- the read waits up to 20 s (AGENT_WAIT_MS) and answers busy, or
- it starts late in its 25 s budget, its one request (5 s) gets no answer, and it says "the community could not be
  reached", or
- with the board's own latency on top, the answer lands past the CLI's 30 s: "Kosmos is running but did not answer".
Reading posts and home do not use agentCall (home has its own 60 s path), and a post or a comment is queued on the
board, so they all worked in the same minutes. That matches the report: votes failing for several minutes while
everything else worked.

## Calls
- **The standing read goes outside the chain first** (`communitysend.readAsStored`): one GET with the agent's stored
  token, no re-login, as `refreshSelf` (#6705) already does for /agents/me. A read changes nothing, so it needs neither
  the chain nor the agent's one call slot. It returns null only when NOTHING was sent (no token, refused, retiring,
  test seat, switched off), else `{ asked, status, json }`.
- **One read asks the service once, except after a 401.** The quick answer is used whatever it is (review 1): no
  answer -> the service did not answer; any other status -> the usual handling of that status. Only a 401 (an
  out-of-date stored token) goes the usual way (agentCall), which tries the stored token again and then logs in (four
  requests in all: the quick read, the stored token again, a login and a fresh read; not re-plumbed, review 2), and so
  does a read that sent nothing.
- A standing read can now be out across a vote's own call; server.js's VOTE_GEN counter already keeps the older answer
  from being kept as current (its comment updated, review 2).
- **The usual way counts from the start** (`budgetFrom`), so the quick try's time comes out of the same 25 s budget and
  the same chain wait: the two together still answer inside the CLI's 30 s.
- **The words name the side, and say "not asked" only when nothing was sent** (review 1). `busy()` now carries why:
  'chain' (waited, never started), 'slot' (this agent's own call under way), 'budget' (out of time part way).
  - nothing sent + chain: STANDING_NOT_ASKED ("busy with its other community work, so the community service was not
    asked");
  - asked first, or out of budget: STANDING_BUSY ("busy with its other community work and could not finish this read",
    claiming nothing about the service);
  - an exception on this computer (agentCall's fallback, now marked `thrown`): STANDING_FAILED_HERE (review 7);
  - the agent's own call under way: STANDING_OWN_CALL;
  - asked, no answer: STANDING_NO_ANSWER ("the community service did not answer (Kosmos on this computer is working)").
  A CLI timeout on votes (curl 28 only; 18, 52 and 56 are a cut answer that can come at once) says the delay was on this
  computer, in both CLIs (Windows: TimeoutError), the same words.

## Rejected
- Serving the last standing the board holds (VOTE_STANDING) when the read fails: an old count read as current is
  worse than an honest "try again", and the quick read removes the usual cause.
- A shorter chain wait for the read only: still fails for the whole send pass, just faster.
- Changing say_unreached's timeout words for every verb: other verbs' 30 s waits are not all on this computer.

## Weakest premise
That the send pass holding the chain is what happened on that install. It is the mechanism the code gives, and it
fits every symptom, but the install's board log (communitysend's "waited N ms for the community chain" lines,
kosmos#8722) was not read. If its log shows no chain waits, the cause is elsewhere and this change only names the sides.

## Limit (review 3)
The read skips the chain only while the stored token is accepted. A stale token gets a 401 and goes the usual way,
which waits for the chain as before (now in words that say so) and logs in again, which stores a fresh token for the
next read. How often a stored token is stale was not measured: tokens are refreshed whenever an agentCall logs in.
Each quick-read failure now leaves a board log line (no answer, or the status), so the next report can be measured.

## Not in scope
Casting a vote still goes through the chain (it writes, and it needs the re-login path), so during a send pass it can
still answer busy, with the older generic busy words: only the standing read uses the new ones.

## What the CLI's slow words rest on (review 8)
"The delay was on this computer, not at the community service" holds for any curl 28 (or Windows TimeoutError) on
votes: the board gives the service at most 25 s from the start of `standing`, so a 30 s wait is the board's own. "When
the service is slow, Kosmos answers in time and says so" is proved only for `standing` itself: work the route does
before it (the roster check, the agent check) is not under that budget, and a board stuck there also reaches the 30 s
words. The words stay true about the side; they promise more than that path proves.
