# holdeventdate-10958: a hold that waits for an outside event can also carry a date to ask again

Card: kosmos#10958 (follow-up to #10951, PR #10965). Design call on the card (issuecomment-7673435140).

## The shape
`onHoldUntil: { event, at }`: the event as #10951 stores it, plus an ask-again date checked as `--until` is.
Either part alone is unchanged. `{ task, at }` and any other pair stay refused.

## Readers changed
1. engine/tasks.js: holdUntilOf accepts the pair; holdUntilState returns { kind: 'event', words, at, met } (checkable,
   no `unchecked`); setOnHold's restate check; the hold-set activity record carries `untilEventAt` beside `untilEvent`.
2. engine/holdstale.js: parked until the date like a time hold; its own met sentence (never "that has now happened").
3. engine/tasklist.js: waitsWords and stateWords say both parts; due once the date passes.
4. engine/projects.js: the agent's held mark says both; the instructions say --until can go with --until-event.
5. engine/taskactphrase.js and web/index.html's copy: the activity sentence says both.
6. web/index.html task page line: "Waiting for: X. To be asked about again on <when>." and its met line.
7. install/kosmos and tools/windows/kosmos-cli.js: accept --until-event with --until; their list marks and the line after
   a hold say both.

8. The iPhone app (ios/Kosmos/TaskPageLogic.swift): the two activity phrases, the task page line, and the stored
   choice (an event is read before `at`, so the form never shows the pair as a time hold and Save sends it back whole).

## A call changed in flight
The design comment on the card said the iPhone app would be left alone. It could not be: ios/LogicTests/taskpage runs
every event in engine/taskactphrase.test.js through both the page's renderer and the phone's and requires the same
words, so the new record shapes either go into that list with a phone change, or stay out and leave the phone's parity
held only by the list not having them (#7184's trap). And the phone read `at` before `event`, so its form would have
shown the pair as a plain time hold. The phone tests run with swiftc (ios/LogicTests/run-taskpage.sh), never a simulator.

## Known limits on an iPhone app from before this change
- Its form reads `at` before `event`, so it shows a pair as a time hold. Saving with only a new reason is safe (it sends
  the stored condition back whole), but changing the time there sends `{at}` alone and drops the event the person could
  not see. Updating the app fixes it; the board cannot tell an old app's `{at}` from a meant one.
- The date-passed `hold-stale` record has no `met`, so an older app shows the posts rule's line, which gives the wrong
  reason (posts in the room) but never says the event happened. Writing `met` would have made it say that.
