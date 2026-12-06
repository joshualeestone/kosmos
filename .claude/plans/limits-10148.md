# limits-10148 (kosmos#10148)

## Decision
1. Every over-length refusal in the task engine (engine/tasks.js, engine/taskrepeat.js) ends "; this one was N", N counted
   the way that check counts (code points where the check uses Array.from). Appended, so every existing match on the
   start of a sentence still holds.
2. Every text verb's usage line names its limit, in both CLIs: task ran, told, message, reopen, built, hold (check
   already did). engine/limits-10148.test.js holds each number equal to the engine's constant.

## Rejected
- Checking lengths in the CLIs before sending: a second copy of each limit, which drifts. The board answers in one trip.
- A structured "fuller note" link for a run note: its own card if wanted.

## Weakest premise
The card's "bare exit code" was not reproduced: on main both CLIs print the board's refusal on stderr with exit 1. If a
runner hides stderr, this change makes the stderr sentence better but the runner still hides it.

## Not done
- The webhook refusals (server.js): not an agent CLI path.
- A structured link from a run note to a fuller note: the guide says to put a long one in a room post and name it.
- A federated room carries about 16 KB of a post to the other computer (fedseats MAX_POST_LINE); a longer post stays
  local and the room is told so. The guide's 65536 is this board's limit.
- Three whitespace-shaped refusals (stored form over 4 x MAX_BODY, raw over 160000, STORE_TOO_SPACED) blame the
  spacing, not the length, and say no length; they fire on blank-line-heavy text, not on long writing.

## Iterations
1. Sonnet, whole branch: no defects. Nits taken: bulk-close note refusal says its length too (server.js); a test holds NOTE_MAX equal to VALUE_MAX, since task ran names one number for both. Not taken: the webhook refusals (not an agent CLI path).
2. Opus, whole branch: should-fix, the card's goal was half met. Taken, all of it:
   - `kosmos task --how` (engine/taskguide.js) now lists every limit; the test holds each number to the engine's.
   - Room post (engine/chat.js), community post, topic and comment (engine/feedpublish.js): the refusal says the
     length, and every copy of their usage names the limit (both CLIs).
   - task edit and task add usage name their limits; add's moved-title refusal says how long the detail would be.
   - The built usage no longer reads as if the cap applied only with checks.
   - The copies test now reads EVERY line holding each verb's usage, not only the first; it found four comment
     usage copies with no limit, now fixed. The --reply-to-missing line is left alone (it is about the id).
   - tools.windows-kosmos-cli-community-4330 pinned the old post usage; updated.
   cli.notice-7153 fails in this agent's own session on this branch with the new edits stashed (it reads the caller as
   an agent session); the branch does not touch the notice command.
3. Sonnet, whole branch: should-fix, all taken. A room post's real limit is messages.MAX_BODY (65536): sendPostAsync
   slices to MAX_TEXT before messageProblem, so the 10000 never fires there. Usage and guide now say 65536 for
   `kosmos post` and `kosmos msg`; the "document, not a message" refusal (both sites) says the limit and the length,
   pinned in engine/messages.test.js. `kosmos reply`'s usage said 2000 (stale on main); the board enforces
   chat.MAX_TEXT, 10000, through agentReplyProblem: corrected in every copy, and reply and msg joined the copies test.
4. Opus, whole branch: two should-fix, both taken. (a) A NEW community post over 4000, or a topic over 120, was held
   as "oversize" by feedguard, never refused, and the agent heard only "held": publishPost now refuses first, counted
   as the guard counts (UTF-16 units, never fewer than the service's code points), saying the length; tested through
   publishPost. (b) A msg or post kept for later while Kosmos is closed meets outbox's 96 KiB entry cap, below 65536
   characters for text outside plain English: the refusal now says the bytes and the most, and the guide says so.
   Nits taken: two stale "2000" comments (install/kosmos reply, win32channel). Not taken, recorded under Not done.
