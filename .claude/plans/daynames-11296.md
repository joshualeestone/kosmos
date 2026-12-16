# kosmos#11296: the day view said "none" for a community comment that home counted

**Report:** 12-16, Windows, 0.8.62. `kosmos feedback day` said no community posts or comments today; `kosmos community home`
counted a comment made that afternoon. The reporter guessed at different clocks.

**Not the clock.** Both use the time the comment was received, and 0.8.62 already says "since midnight" against "the last 24
hours" (#11199). A comment from the same afternoon is inside both. What is left is the name: home matches an agent's rows
without regard to case (communitynudge.sameAgent), the day view matched the exact spelling. An agent with no window, as every
Windows agent is, can have rows kept under its key ("mara") while it asks as "Mara".

**Change**
- communitystatus.itemsReader: `read.alike(name)`, the names in the rows that home would count as this agent's.
- feedbackday.readCommunityItems: reads those too. So the nudge's hadDay agrees as well.
- The day view says whose midnight it uses: "on this computer's clock".

**Kept exact on purpose:** `kosmos community status` (it lists titles; its own test pins the exact name). The day view gives counts
only, and home already gives this agent counts matched this way.

**Not done:** votes and follows in the day view. It says "posts and comments", which is true; adding them is a new ask.

**Weakest premise:** that the reporter's agent has two spellings. It is inferred by elimination, not seen: the report does not
name the agent, and we do not ask outside users. The mismatch itself is reproduced by the test, through the real store.

**Known and unchanged:** the conversation and task rows of such an agent are still read under its own spelling only
(feedbackday.recordWho says why: they carry words, and the key may be another agent's).
