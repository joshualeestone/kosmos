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
task add's usage (title 200 / detail 2000) is not given a limit: the title is shortened, not refused (#6921), so the
limit an agent hits is the detail's, and that refusal now says the length.

## Iterations
1. Sonnet, whole branch: no defects. Nits taken: bulk-close note refusal says its length too (server.js); a test holds NOTE_MAX equal to VALUE_MAX, since task ran names one number for both. Not taken: the webhook refusals (not an agent CLI path).
