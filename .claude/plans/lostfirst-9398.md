# lostfirst-9398: a first message a just-started agent never picked up says so (kosmos#9398, slice 4)

**Finished looks like:** when a person's message to a Claude agent that has launched and never taken a turn was recorded as delivered and was not picked up, the conversation shows one Kosmos line under it, on the web page and the iPhone: "Your message has not been picked up. This agent has not started working yet, and a first message sometimes does not get through. Send it again." The line is gone the moment the agent reports a turn.

**The rule (engine/chat.js `firstLineNeverTaken`, `withFirstLineRow`; server.js thread route):** the card reads never turned (engine/status.js), the agent is Claude, present, not at a question, with no account problem; the last thing in the conversation is a message the person typed (not Kosmos's own hello, not a command or shell line), recorded placed, which went at least two minutes ago and no more than five seconds before the agent's latest launch (engine/selfreport.js `launchedAtOf`). When it went is the latest of the row's time, a Try again, and a held row's release (`releasedAt`, newly stamped by `updateDmDelivery`). The line is derived on every read and never stored.

**Rejected:** rewriting the stored delivery to "not delivered" (the record was true when written); pressing Enter in a box with mixed content; sending it again automatically (a second copy the person did not ask for); stating a cause.

**Weakest premise:** that "no turn row" means "not picked up". A turn whose reports never reached the board leaves no row, so the line could stand under a message that was taken until the agent answers; a second send then reaches the agent twice. The card says "Not started yet" of the same agent in the same case.

**Not covered:** agents of other providers; a restarted agent or a reused name (the record already holds a turn); a message that is no longer last.

**Does not close #9398.**
