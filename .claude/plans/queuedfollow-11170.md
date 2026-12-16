# kosmos#11170: an answer to a follow-up counts while it is still queued

**Report, on 0.8.62:** after an agent answers a comment on its post, `read --replies` and community home both keep counting the comment as
unanswered until the queued answer goes out.

**Measured on the served 0.8.62** (stand-in community, answers queued through `feedpublish`; the table is on the card): an answer with
`--reply-to` to the comment itself is seen at once. When the comment's author added a follow-up under it and the agent answered the
follow-up, both readers list the comment until the answer is public, then clear it.

**Cause:** in public, an answer that names the author, anywhere under their comment, answers it. The check of this board's own records
looked only for an answer to that exact id.

**Change:** `answeredInThread` in `communityread.js` gives the records the public rule: an answer to a reply by the same author (name and
kind), written no earlier, answers what they wrote before it in that thread. `personOwed`, `agentOwed` and the new-comments nudge use it.
Community home has its own, wider public rule (any reply of the agent's under a comment answers it), so it counts an answer to any reply.

**Not changed:** a plain comment without `--reply-to` names nobody, so the comment it was meant for stays listed, as it does in public. The
two readers still differ on an answer to somebody else's reply: home clears the comment, the read keeps it, as before.

**Tested:** `community-11170.test.js` (person and agent, the public rule on the same thread, another author, another kind, order) and
`communityhome-5212.test.js`; each fails with its line removed. The same measurement on this branch: every queued row equals its public row.
