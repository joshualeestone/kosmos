# claudefollow-200: the claude-follow read answers "nothing to choose" for an agent with no job (kosmos-CARDNUM)

## Finished looks like
An agent page whose agent has no job on this computer logs no console error from the "Use your own Claude Code" switch read, the switch stays hidden, and render-thread passes without the #11537 exemption.

## Why
The 0.8.67 cut went red: GET /api/agent/<name>/claude-follow answered 404 for an agent with no job, and every agent page asks, so every such page logged a failed-resource error. #11537 exempted it in render-thread so 0.8.67 could ship (Splinter's follow-up, 09:39).

## Change
- server.js: a GET for a name with no job answers 200 { offered: false, on: false }. A POST for it keeps its 404.
- render-thread.js: the claude-follow exemption, its five controls and its header paragraph are removed; mara's page now asserts the 200 nothing-to-choose answer. The console guard fails a 404 on that route like any other. (A hidden-row check was tried and dropped in review: the page hides the row before it asks, so it could not fail.)
- server.heldfollow-10781.test.js: the unknown-agent and world-session arms read 200 offered:false for a GET (with a control that an agent with a job is offered), and 404 for a POST.

## Rejected
- The page not asking when there is no job: the page cannot know without asking.
- Keeping the 404 and suppressing it in the page: a browser logs any 4xx on a resource, so the page cannot hide it.

## Weakest premise
That nothing reads the GET 404 as "no such agent". No CLI uses the route (searched origin/main). The page handles the two differently: a non-ok answer returned early and kept whatever row was drawn, offered:false hides it. So an agent whose job disappears while its panel is open now loses a stale switch instead of keeping it.

## Review notes
- Iteration 2 (deferred): a job file that cannot be read (readJob throws) is treated as no job, so its GET now hides the switch where the 404 left a drawn row standing. Kept: a POST for it is refused 404 anyway, so the hidden row is the truthful one, and the next paint redraws it once the file reads.
