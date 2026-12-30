# schedmissed-ios-11974: the iPhone mirror for kosmos#11974

**Goal:** the iPhone's missed-run sentence matches the page (since #11975) for a repeating task with nobody on it: say no run was reported and to check what runs it on its schedule, never "Ask its agent".

**Decision:** mirror the page's `nobodyOn` (whoNames empty) in `Tasks.repeatSentence`, and pin all three sentences to the page's source text, so the two cannot drift. The owned sentences stay word for word.

**Rejected:** deriving "nobody on it" from the row's state or the who chip. The page uses whoNames, and so must the app.

**Out of scope (nits):** the debug sample rows' whoNames; an "On a schedule" chip on iPhone decision rows.

**Tests:** ios/LogicTests/tasks/main.swift (run-tasks.sh), and mutants on both branches.
