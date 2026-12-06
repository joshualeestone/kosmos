# missedpush-10152: a phone notification when a missed repeating run waits on the person

Card: kosmos#10152 (follow-up to #10146). Taken from Ice Cream Kitty 12-05 19:15. Built on PR #10165 (pjmissed-10153,
599df01c9b), stacked on #10156 (missedtell-10146).

## Finished means
When a repeating task starts waiting on the person for a missed run (missedtell.personReviewMissed, or
unreviewedMissedDown: the rule the Tasks route and the app icon use), the board sends one phone notification for it,
once per stall: nothing more is sent until the task stops waiting (it ran, Leave it, held, closed, paused). Then a push
that went out is acked so its deferred email is called off; an ack that cannot be handed over is retried for 10 minutes.
A removed project's outstanding pushes are acked once at the removal (not retried: an ack refused then, Kosmos+ off
or no token, leaves the email). Tests pin each arm with controls, and the board's minute
timer runs it.

## Decisions
- **Kind: needs_you, not a new kind.** The coordinator already words it ("<Agent> needs you in <Project>") and the
  iOS and Android apps already handle it, so nothing changes at the coordinator (frozen for 0.8.49) or in the apps. The
  card expected a new kind; needs_you is true here (the task is in Needs Your Decision). Rejected: `ready` (says work
  is ready for a check, which is false) and a new `missed` kind (a coordinator, iOS and Android change for different
  words on the lock screen).
- **needs_you is emailed when nobody deals with it within 30 minutes** (coordinator NEEDS_YOU_DUE_SECS, at most one per
  agent a day). For someone away for hours, which is #10146's report, that is wanted. The ack when the task stops
  waiting calls the email off, so a task that ran in the meantime is not emailed.
- **When:** when the task starts waiting on the person, not at the wake. #10146 review 3 put an hour's grace after the
  wake before a missed run waits on the person, so the push follows the same rule rather than buzzing for a run the
  owner restarts in that hour.
- **Recorded whether or not a phone was reached** (notices off, no phone, the cooldown): a miss is not sent hours late
  after the person turns notices on.
- **At most one push an hour per task** (missedPushSentAt, kept after a stall ends): a task that repeats every few
  minutes and runs late now and then starts a new stall each time. A stall inside the hour is recorded unsent, like
  one the cooldown drops, so it is not sent late. For a task the person reviews that keeps running late, that is still
  up to 24 pushes a day, the rate owed() allows the agent-reviewer tell (#6893); a per-day limit for minute tasks is the
  change if that proves too many.
- **The minute step is missedtell.missedPushTick** (the down-time record check and the seed mark), so the tests run it
  rather than reading server.js.
- **Each stall has its own id** (the missed slot, the minute the stall began, the task number, then the project
  id, so a cut to the coordinator's 120 characters takes only the end of a long project id): the coordinator drops an
  id it has stored, so a stall that ends (pause, hold, a holder removed) and comes back for the same missed slot sends a
  new push, within the hourly limit, rather than one the coordinator would drop.
- **Its own cooldown class** (`needs_you_missed`, a board-side flag as #7212's stall and #9705's stop), so it neither
  swallows nor is swallowed by the agent's own needs_you buzz.
- **No burst on update:** the board's first sweep after this ships records what already waits without sending
  (a `missedpush-seeded` mark in the store).
- **Down times that cannot be read skip the sweep** (boardup.read() null), rather than reading as none and acking every
  sleep-missed push. That holds for a file that cannot be read; a damaged file is rewritten empty at the next beat, so
  there the down times are lost and the acks come a minute later (the Tasks route stops showing those tasks too).
- **A second project record with the same id is skipped:** projects.mutate writes only the first, so its marks could
  never be stored.
- **The seed mark is written before the sweep**, so a store that cannot take it skips the sweep rather than recording
  every stall unsent.
- **The cooldown drops more than a missing phone:** two tasks with the same holder that start waiting in the same
  5 minutes buzz once; the second is recorded and not sent.
- **Marks are saved with projects.mutate**, which stamps the project's updatedAt, as the missed-run tell's marks
  already do; nothing found reads a project's updatedAt for ordering.
- **Cost accepted, a damaged down-time file:** the board rewrites it empty, so sleep-missed pushes are acked a minute
  later and their emails called off. The Tasks route stops showing those tasks at the same moment.
- **Cost accepted, a push the person opened:** nothing acks it while the task still waits, so the coordinator emails
  it at 30 minutes, as for any needs_you the person has not dealt with. Dealing with the task (run, Leave it) acks it.
- **Cost accepted, the cooldown and the email:** after a night asleep every daily task of one holder starts waiting in
  the same minute; one buzzes, naming its project, and the rest are recorded unsent. When that one task runs, its ack
  calls off the coordinator's email although the others still wait. They still show in Needs Your Decision and on the
  app icon; the push is a pointer to that list, not a count of it.
- **A holder already asking the person is not skipped** (missedForPersonCount skips it for the count): the question is
  about other work, and the push keeps its own cooldown.
- **Cost accepted:** the coordinator emails at most one needs_you per agent a day, so a missed-run email uses that
  agent's email for the day; a real question from the same agent later that day is pushed but not emailed.
- **Agent named:** the task's first open holder (tasks.claimWho), else the first named.

## Weakest premise
That the person reads "<Agent> needs you in <Project>" as enough to open the task. The lock screen does not say it is a
missed run; the phone's extension finds no words for a `missedrun:` id (phonenotice answers 'unaskable'), so it shows
the plain notice, and tapping it opens the agent's conversation, not the task. A second slice can give it words through
engine/phonenotice.js.

## Not done
- Words on the lock screen (above).
- The email says the agent needs the person; it does not say a run was missed (coordinator words).
