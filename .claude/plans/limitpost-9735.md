# kosmos#9735: a room post to a swarm paused at its token limit is kept, not refused

## What the report was, measured
- The report: "could not get this post to anybody", on 12-01, to a colleague whose seat was "paused at its token limit"; the reporter learned of the pause from a direct message's error.
- "Token limit" is Kosmos's own daily swarm limit (swarm.sweepOnce pauses with pausedBecause 'limit'), not a provider usage limit. The direct-message error is swarm.pausedSentence ("paused itself at today's token limit").
- chat.deliverWithGap refuses any line to a paused swarm (chat.js, #3564). The room fan-out (messages.sendPostWithDelivery finish) had no hold for that refusal, so the member's outcome was could_not, and with no other member reached the post was refused (messages.js "could not get this post to anybody").
- A provider usage limit on a Claude agent with a readable reset is already held (#5805); not the reported case.

## The change
1. messages.js finish(): a could_not for a colleague's post (operator !== true, room-hold brake off) to a member whose card reads swarm active false with pausedBecause 'limit' is kept in roomhold (addressed mark kept), the member's taken held ids are put back, and every id is noted in a `.paused` note file. Outcome held, reached + 1.
2. roomhold.js: notePaused / pausedProjects / forgetPaused / pausedByLimit, a `.paused` file beside `.cap` sharing readNotes/writeNotes. forget() removes it.
3. roomhold.flushReleased: a member with pause notes whose card no longer reads switched off, not in a fresh working turn, and addressable is flushed for those projects (why 'paused').
4. server.js: the sweep's log line names the paused release.

## Decided
- Only the limit pause. A pause the person made (Stop now, set to paused) keeps the refusal, as a direct message to it does: the person chose that.
- Only a colleague's post. The person's own post keeps the refusal and its sentence, which tells them how to switch the swarm back on now.
- Rejected: holding in keepTaskLine (kosmos msg) too. The card is about room posts; a direct message already says why.
- Weakest premise: that the reporter's member was a swarm paused by its daily limit. The report's words match swarm.pausedSentence and the sweep's own message; a provider limit would read "usage limit".

## Not covered
- An asked post is still dropped a day after it was posted (#4926 R2, HELD_ASKED_MAX_MS), as for every other hold; the resume is always within that day.

## Tests
engine/roomhold-paused-9735.test.js: kept not refused; controls (stopped pause, person's post); sweep waits while paused, tells once on resume, not twice; no note means no flush; note on disk and forgotten; pausedByLimit truth table. Perturbations of every site killed except a redundant prune, which was removed.

## Review rounds
- Round 1 (sonnet): W1 the paused flush lacked the usage-limit, sign-out and menu checks its siblings have (it would take, try and put back every minute): fixed. W3 a post kept when its note could not be written would wait forever: fixed, the note is written first and a failed note refuses as before. W2 the release flushes the whole project, not only the noted ids: deferred, by design and as the cap path does; flushOnIdle's own gates still apply (a digest room tells only asks, an input-held post is held again by inputHold and put back). Tests added: note failure, brake, still-limited after resume, older held ids noted. NIT isNamedOurs strictness: kept, a swarm is always our agent and addressable requires it anyway.
- Round 2 (opus): W1 (SELF, the round 1 release block) no backoff, so a refusal it does not pre-check (quiet hours, the usage cap, text in the box) churned every minute: fixed with a CAP_RETRY_MS backoff when every line was refused, and the comment's "nothing is taken" sentence deleted. W2 pausedProjects can drop a note while another flush (a digest, a turn end) has the ids taken out: fixed, flushOnIdle notes a limit-paused member's ids again when it puts them back. W3 the hold fired on any could_not for a limit-paused card: fixed, chat's paused gate marks its verdict pausedSwarm and only that is kept. CONVENTION stale test count: fixed. NIT menu gate untested: test added.
- Round 3 (sonnet): W1 the sender was not told when a kept post goes, and W2 the stale rule could drop it before the swarm came back: fixed together, heldUntil is the next local midnight (when swarm.sweepOnce switches a limit pause back on), returned to the sender and recorded on the post's row, where staleHeld counts the post's age from it. A person who switches the swarm on earlier gets it at once through the release.
