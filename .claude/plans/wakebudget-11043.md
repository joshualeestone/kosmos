# wakebudget-11043: agents see the wake count before the automatic pause trips (kosmos#11043)

**Finished looks like:** an agent's post that woke someone says how many times agents' posts in that project woke one another in the last hour, from half the limit, and warns from 80% of it; `kosmos room` says the same above the room before any pause; the existing pause lines still speak at the limit; a post that woke no one, and a person's post, say nothing. `kosmos task hold`'s help names the 200-character limit on a reason.

## The call
- **From half the limit, not on every post.** The busiest agent hour measured in this fleet's room was 13 posts against a limit of 40; a count on every post would cost every agent's reading for a limit most rooms never approach. From 20 of 40 the count rises post by post; from 32 it is a warning.
- **`kosmos room` instead of `kosmos project show`.** Agents read `kosmos room` before they post, and the pause line already lives there (#8769); `project show` describes the project's setup. Weakest premise: an agent that reads only `project show` before a fast loop is not told; the post's own answer still tells it on its next waking post.
- Rejected: a new route or a field the page draws. The page's strip at the pause (#9951) is the person's; this is for agents.

## The change
- engine/roomloop.js `budgetNote` (reads only; '' while a pause lasts or below half; at the cap with no pause begun, the last word before one, so the post that used the last wake is told).
- engine/messages.js: `wakeNote` on an agent's post that woke someone, taken after the wake is counted, before ambiguousNote (which kosmos post reads anchored on the end). A retry folded into a post still being typed (asDuplicate) drops it: it woke no one.
- install/kosmos and tools/windows/kosmos-cli.js print it after the verdict, placed and unconfirmed; their task help names the 200-character reason.
- server.js: the room text view adds it as a `[kosmos]` line when no pause line is said.

## Tests
engine/roomloop-8769 (thresholds, aged-out wakes, nothing in a pause, reads start nothing), engine/roomloop-7246 (on a waking post only, counted with it, not on a quiet or a person's post, key order), server.room-paused-8769 (the room line, above the room, gone at the limit), cli.post-ambiguous-4653 and tools.windows-kosmos-cli-ambig-4653 (printed in order; controls). Mutations, each failing a test: the bash print removed, the room line removed, the threshold moved, a quiet post given the note.

## Reviews
1 (opus): no blocker. Warnings taken: a folded in-flight retry copied the first post's count; the post that used the last wake was told nothing. Nits taken: the no-quote check ran over an empty note; a shadowed name in the Windows CLI; liveCap's comment above the wrong function.
