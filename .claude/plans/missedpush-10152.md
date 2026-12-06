# missedpush-10152: a phone notification when a missed repeating run waits on the person

Card: kosmos#10152 (follow-up to #10146). Taken from Ice Cream Kitty 12-05 19:15. Built on PR #10165 (pjmissed-10153,
599df01c9b), stacked on #10156 (missedtell-10146).

## Finished means
When a repeating task starts waiting on the person for a missed run (missedtell.personReviewMissed, or
unreviewedMissedDown: the rule the Tasks route and the app icon use), the board sends one phone notification for it,
one per task per missed run that put it there. Once the task no longer waits (it ran, Leave it, held, closed, paused),
the notification is acked so its deferred email is called off. Tests pin each arm with controls, and the board's minute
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
- **Recorded whether or not a phone was reached** (notices off, no phone, the per-agent cooldown): a miss is not sent
  hours late after the person turns notices on.
- **Agent named:** the task's first open holder (tasks.claimWho), else the first named.

## Weakest premise
That the person reads "<Agent> needs you in <Project>" as enough to open the task. The lock screen does not say it is a
missed run; the phone's extension finds no words for a `missedrun:` id (phonenotice answers 'unaskable'), so it shows
the plain notice. A second slice can give it words through engine/phonenotice.js.

## Not done
- Words on the lock screen (above).
- The email says the agent needs the person; it does not say a run was missed (coordinator words).
