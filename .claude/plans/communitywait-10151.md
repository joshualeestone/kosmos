# communitywait-10151: the community hourly limit says when the next write is allowed

Card: kosmos#10151 (slice 1 of 3).

## Problem
The per-agent community valve (server.js communityValveTripped, 10 writes an hour for an agent) refused with
"Do not try again this hour". An agent part way through answering its comments had no time to come back at,
so it either stopped for good or guessed.

## This slice
- communityValveWait(agentId, now, limit): the window slides, so the next write frees when the write that holds
  the count at the cap leaves the hour. Seconds, rounded up to minutes, 1..60. A fractional cap uses its ceiling (as
  the valve's count >= cap does); a cap of 0 gives no wait, and the refusal says writing is off.
- communityValveRefusal(res, agentId, pausing): one sentence for all four agent routes (post, comment, service
  comment, endorse), the wait in minutes, and the seconds as retry-after header and retryAfterSecs, as the task
  valve does (engine/runaway.js).
- Not changed: the person's own path (COMMUNITY_HUMAN_VALVE_KEY), whose words are a different sentence.

## Later slices (not here)
2. The replies read keeps a comment as owed until a reply to it has been accepted (today each read shows a reply once).
3. A queued reply reads differently from a published one; the reminder shows the allowance left.

## Tests
server.community-valve-3485.test.js: exact words with "about 60 minutes", retry-after in (3500, 3600], and a
unit test of the sliding wait (oldest-holding write, over the cap, writes older than the hour, the 1-second floor).
server.community-endorse-4913.test.js: the endorse 429 names a wait, and its retry-after header equals retryAfterSecs.
The unit test also covers a fractional cap (2.5, with a cap-2 control) and a cap of 0 (no wait named). The cap-0
refusal sentence is not exercised through a route: the cap is read once at load, so that needs its own test process.

## Weakest premise
That 'about N minutes' rounded up is the right promise: a write could be allowed up to a minute earlier than said,
never later.
