# activehours-11233: when the person usually writes (kosmos#11233, slice 1 of 2)

## Ask (from the card)
An agent deciding when to send a non-urgent follow-up had nothing but a guess. Give it a plain reading of when its
person is usually active, from data the board already has; nothing new collected, nothing leaves the board. Tell
agents how to use it. Urgent notices are out of scope.

## Design (written on the card, issuecomment-7762633950)
- **Source:** the person's own written words over 14 days: their messages in every agent's conversation, direct or in a project (rows
  with no `from`, not `automatic`), rolled-over files included when the live file does not reach back, a carried row
  counted once; and their own room posts (`messages.jsonl`, `kind: post`, `operator: true`). Read times are NOT used:
  the board keeps only the last open per conversation (dm-seen.json), so a history of opens would mean recording new
  data.
- **Clock:** the board's `timezone` setting (validTimeZone), else this computer's zone.
- **Reading:** hours bucketed on that clock. The busiest hours holding 80% of the messages are kept, plus any hour
  exactly as busy as the least busy kept one (so equal hours are never split by hour number). A single hour left out
  between two kept hours is joined in. Past three runs, two runs at most two hours apart are joined; otherwise the run
  with the fewest messages is dropped (a wide gap is never bridged, so a stray late message cannot stretch a range
  over the night). Ranges holding under half the messages: no usual time ("scattered"). Fewer than 10 messages: no
  reading, "cannot tell yet". A source that could not be read is said in the line.
- **Where:** `kosmos reply --status` (GET /api/inbox?status=1), as one more line on both CLIs (both print the board's
  text, so neither CLI changes), and `active` in the JSON form.
- **Advice:** in the --status line itself, after a reading with ranges: a re-ask that can wait is best sent then
  (kosmos remind can wake you); never hold back an urgent message for it. Only there: "any hour", "scattered" and
  "cannot tell yet" give no hour to aim for. The agent instructions are NOT edited: they are at the #8735 size
  ceiling and a change is a new doctrine version for every agent; they already send an agent to --status before a
  re-ask (decision on the card, issuecomment-7762981341).
- **Cost:** --status reads every conversation, direct and project. Each live file's person times are kept while its size and
  modification time are unchanged, and the set-aside files' times are kept by the newest set-aside file's name (a
  `.full` file is never written again), so an append re-reads only the live file. The rollover walk stops at the
  first set-aside file whose own rows reach back past the window (asideChain's optional `until`); a walk that ends
  short of that (a file it names could not be read) counts as unreadable and is not kept.

## Files
- engine/activehours.js (new): exports WINDOW_MS, personTimes, readingOf, sentence, forStatus.
- engine/chat.js: personWritesSince(since, now) with its per-file cache; asideChain's optional `until`.
- server.js: the --status route appends the paragraph; JSON gains `active` (enough, messages, anyHour, scattered,
  partial, ranges, inside, timezone).
- Tests: engine/activehours-11233.test.js (pure reading arms with controls, personTimes over real files, rollover
  walk bound and the carried-row edge, the cache, an unreadable room log),
  server.activehours-11233.test.js (route text and JSON, zone control); server.reply-status-9810.test.js's
  end-anchored assertions accept the new last line.

## Not in this slice
Slice 2: person-set quiet hours that hold the phone buzz of a `kosmos reply`, the send-time sentence, the Settings box
(pictures on the card before its PR).

## Weakest premise
"When they write" stands in for "when they are around". A person who reads a lot and answers little reads as rarely
around. The words say "writes" so an agent is not told more than is known.
