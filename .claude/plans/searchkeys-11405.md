# searchkeys-11405: the search tests put the cursor back when a slow runner lost it (kosmos#11405)

## Done when
The chat and room search tests time the first typing. If it took more than 5 s and the box then has no keyboard, they tap back
in and say so in the run's log. Lost after quicker typing, they still fail. The app is unchanged.

## What the simulator's log shows (job 154483814569, both tries)
- After the first letter, the app's main thread went from "Keyboard adds a string" to "send control actions" in 5.3 s and
  4.6 s. For later letters the same step takes 2 to 8 ms. Our code for a typed letter had not run yet.
- SpringBoard dropped the app's keyboard connection 5.25 s after the keyboard's last signal on both tries, and the app then
  gave up the cursor. On the second try the stall had ended 0.5 s before, so our own search work is part of that time.

## Decisions
- Test only. iOS drops the keyboard of an app that does not answer for about 5 s (inferred from the two times above).
- 5 s is that limit. A quick loss would be the app's own bug, so it must stay red.
- The printed line carries the seconds, so a later reader can tell a slow runner from a bug.
- The room test has not failed this way; it types the same way, so it gets the same guard.
- Rejected: tapping back in whatever the time (it would hide an app that drops the cursor), and raising a timeout.
- Weakest premise: what held the main thread. It looks like the simulator's keyboard, but no stack was taken, and the app's
  own code that answers "the keyboard is up" could have run there.
- Not reproduced on demand, so the guard is first seen working when a slow runner does it again.
