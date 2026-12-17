# searchkeys-11405: the search tests put the cursor back when iOS took it (kosmos#11405)

## Done when
The chat and room search tests, before adding words to a search already begun, tap back into the box if it lost the keyboard,
and say so in the run's log. The app is unchanged.

## What was found (job 154483814569, both tries, from the simulator's own log)
- The first key of the search reached the app. iOS's keyboard code logged "Keyboard adds a string", then nothing for 5.3 s on
  the first try and 4.6 s on the second, then "send control actions", which is when the text field is told.
- So the app's search code had not run yet: the time was spent inside the simulator's keyboard.
- Meanwhile SpringBoard dropped the app's keyboard connection (about 5 s after the key), and the app was made to resign the cursor.

## Decisions
- Test only. Nothing in the app asked for the keyboard to go, and nothing it does could have made the key wait.
- Only the second piece of typing is guarded. The first types once the keyboard is seen up.
- It prints a UI-NOTE instead of passing silently: a bug that drops the cursor in the app would look the same to the test.
- Rejected: raising a timeout (nothing waits on one), and skipping the second half of the test.
- Weakest premise: what held the key for 5 s. Keyboard haptics were starting at that moment, which the log shows, but no stack was taken.
- Not reproduced on demand. The guard is seen working only if a slow runner does it again and the note is printed.
