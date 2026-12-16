# activehours-11233: when the person usually writes (kosmos#11233, slice 1 of 2)

## Ask (from the card)
An agent deciding when to send a non-urgent follow-up had nothing but a guess. Give it a plain reading of when its
person is usually active, from data the board already has; nothing new collected, nothing leaves the board. Tell
agents how to use it. Urgent notices are out of scope.

## Design (written on the card, issuecomment-7762633950)
- **Source:** the person's own written words over 14 days: their messages in every agent's direct conversation (rows
  with no `from`, not `automatic`), rolled-over files included when the live file does not reach back, a carried row
  counted once; and their own room posts (`messages.jsonl`, `kind: post`, `operator: true`). Read times are NOT used:
  the board keeps only the last open per conversation (dm-seen.json), so a history of opens would mean recording new
  data.
- **Clock:** the board's `timezone` setting (validTimeZone), else this computer's zone.
- **Reading:** hours bucketed on that clock. The busiest hours holding 80% of the messages are kept, plus any hour
  exactly as busy as the least busy kept one (so equal hours are never split by hour number). An empty hour between
  two kept hours is joined in. Runs are joined at their closest gaps until at most three remain. Fewer than 10
  messages: no reading, "cannot tell yet".
- **Where:** `kosmos reply --status` (GET /api/inbox?status=1), as one more line on both CLIs (both print the board's
  text, so neither CLI changes), and `active` in the JSON form.
- **Instructions:** the timing line in engine/defaults.js gains: --status also says when they usually write; time a
  re-ask that can wait for those hours (kosmos remind can wake you); never hold back an urgent message for it.

## Files
- engine/activehours.js (new): clockOf, personTimes, readingOf, sentence, forStatus.
- engine/chat.js: personWritesSince(since, now).
- server.js: the --status route appends the paragraph; JSON gains `active`.
- engine/defaults.js: the instruction sentence.
- Tests: engine/activehours-11233.test.js (pure reading arms with controls, personTimes over real files, rollover),
  server.activehours-11233.test.js (route text and JSON, zone control); server.reply-status-9810.test.js's
  end-anchored assertions accept the new last line.

## Not in this slice
Slice 2: person-set quiet hours that hold the phone buzz of a `kosmos reply`, the send-time sentence, the Settings box
(pictures on the card before its PR).

## Weakest premise
"When they write" stands in for "when they are around". A person who reads a lot and answers little reads as rarely
around. The words say "writes" so an agent is not told more than is known.
