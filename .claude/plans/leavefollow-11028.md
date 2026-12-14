# kosmos#11028: iPhone Leave it follow-ups from #10161's review

Branch leavefollow-11028, built on #11029's head (leaveit-10161) until that merges.

1. A 401 or 403 is the phone's sign-in line (Board.phoneShutOut, kosmos#7840's rule), in Tasks.leaveMissedWords and NewTask.result. Any other refusal keeps the Mac's own sentence.
2. Every Leave it answer scrolls the list to its header line (TasksTab counts answers in leaveAnswers; the list scrolls to the notice section on a change), so a refusal on a scrolled row is seen, as the page's msg.focus() does.
3. Tasks.stillLeft: a left row stays released only while a live read draws it under Needs Your Decision. It is forgotten once drawn elsewhere, drawn nowhere, or placed by a layout. The list hands the forgotten ids back to the tab (forgetLeft) after every live read and layout.
4. A comment says a left row that misses again keeps its drawn group until the next layout. The vacuous wiring check is fixed; a test covers the project filter together with released rows.

Tests: ios/LogicTests tasks and newtask suites (macOS swiftc, no simulator). Every new rule mutated; each mutant fails.
