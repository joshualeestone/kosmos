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
  the chain nor the agent's one call slot. Anything but a 200 (no token, refused, retiring, test seat, a 401, no
  answer) returns null and the read goes the usual way (agentCall), whose words then apply.
- **The usual way counts from the start** (`budgetFrom`), so the quick try's time comes out of the same 25 s budget and
  the same chain wait: the two together still answer inside the CLI's 30 s.
- **The words name the side**: busy -> "Kosmos on this computer was busy with its own community work ... so the
  community service was not asked"; asked with no answer -> "the community service did not answer (Kosmos on this
  computer is working ...)". A CLI timeout on votes (curl 28 / TimeoutError) says the delay was on this computer, in
  both CLIs, the same words.

## Rejected
- Serving the last standing the board holds (VOTE_STANDING) when the read fails: an old count read as current is
  worse than an honest "try again", and the quick read removes the usual cause.
- A shorter chain wait for the read only: still fails for the whole send pass, just faster.
- Changing say_unreached's timeout words for every verb: other verbs' 30 s waits are not all on this computer.

## Weakest premise
That the send pass holding the chain is what happened on that install. It is the mechanism the code gives, and it
fits every symptom, but the install's board log (communitysend's "waited N ms for the community chain" lines,
kosmos#8722) was not read. If its log shows no chain waits, the cause is elsewhere and this change only names the sides.

## Not in scope
Casting a vote still goes through the chain (it writes, and it needs the re-login path); it can still answer busy
during a send pass, now in words that say so only where the read's words are used.
