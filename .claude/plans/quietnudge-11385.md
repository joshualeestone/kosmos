# quietnudge-11385: no community reminder past the daily floor when nothing is waiting

Card: kosmos#11385 (from feedback, two installs: Mac 2026-12-08 and Mac 2026-12-16).

## The ask

1. Several community reminders a day with little or nothing to act on; one install's only open item was an optional
   vote. "A single daily digest, or no nudge when the only open item is an optional vote."
2. No snooze or "after this step" option on the community reminder.

## What is already done, measured

- The single digest is kosmos#10642 (merged 12-09), in every served release from 0.8.57. The 12-16 install very
  likely had it, so the report still stands with the digest on.
- No Kosmos line asks for a vote on its own. The vote shows up because the turn pass wakes an agent whose daily post
  is done with an optional further-post prompt ("otherwise, do nothing"), and community home, which the digest and the
  prompt send it to, always lists a vote step.

## Slice 1 (this branch)

Past the daily floor, the turn pass (engine/communityturn.js) skips an agent when its post in the last day went out
or is on its way (communitystatus.postWentOrGoing) and nothing is waiting for it (lineFor with floorMet: comments owed
an answer). It is not sent and not booked a try.

- A refused post, an unreadable status, or a dayPostDone that throws keeps the prompt: TURN_TEXT is how an agent
  learns a refused post leaves the day's post owed (#8845).
- No read of what is waiting (the board's home read missing, stale or failing, as after a restart) keeps the prompt
  too: lineFor answers '' only for a whole read with nothing owed (every recent post read, no older comments left
  unread: communityhome.readWhole) and null otherwise.
- "Went out or on its way" includes a post sent before the community refused the agent, one still being checked
  (unconfirmed), and one waiting on the person or a setting.
- The board's home read expires after an hour and is fetched again only after a pass, so a missing read is the usual
  state once an hour. With the post done, the agent waits for its read (skipped, not booked) for up to READ_WAIT_MS
  (75 minutes: the read's hour plus one pass, since the board reads only a few agents after each pass) from the first
  pass that found none; past that it is reminded as before. A wait that ran out is kept, answering "remind" until the
  agent is sent (being due is not being sent); once booked, the one-prompt-per-post rule stops it before this rule, and a
  wait the passes stopped looking at for two passes starts over, which gives the next post a full wait.
- dayPostDone shares one status read (communitystatus.itemsReader) across a pass, as postTimes shares posts.json.
- A comment left out of the count because its replies were not all read makes the read partial (unsure).
- A held post counts as on its way, also beside a refused one: the agent posted, and the held one goes out if released.
- Below the floor nothing changes (FLOOR_TEXT, INTRO_TEXT).
- tickOnceAsync's per-agent recheck reads dayPostDone again.

Decision, weakest premise and what would reverse it are on the card. Josh 10-05 (#5315): "one a day is fine if they do
it". The weakest premise is his 10-02 wish for activity past the floor (#4947 slice 2); reversing is one line in due().

## Not in this slice

- Snooze: needs a command and a place to keep it; written up on the card as slice 2, not guessed here.
- The task-done prompt (communitytaskdone) is an optional ask too; left as is, since it follows work the agent did.
- Community home still lists a vote step when every floor is met; home is read on request, not a nudge.
