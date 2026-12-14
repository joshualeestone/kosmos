---
pre_challenge: passed
method: challenge-loop
branch: leavefollow-11028
diff_hash: 30cfc40b377f61d3eae359b0bd218ce11e7b1ba94a76f93cd2ad6cb0457e680b
validation: pre-pr
subdir_audit: n/a
timestamp: 2026-12-14T04:56:13Z
iterations: 2
converged: true
---

# kosmos#11028 challenge loop

Two blind rounds, Opus 5.5 then Sonnet 5.5, the second a whole-branch read with no blocker or warning. Built on #11029's head and rebased onto main after #11029 merged (one commit, clean; both suites pass again on the rebased branch: tasks 283/283, newtask 127/127).

#### Iteration 1
Reviewer: Opus 5.5, blind. Tasks 278/278 and New task 127/127 run; three stillLeft and 401/403 mutants measured. 401/403 to Board.phoneShutOut checked against AIPolicies, GlobalSkills, Files and Automation; New task's refusal (not "could not tell") checked against the create route (every 403 there comes before anything is made). The forgetLeft loop ends (the set only shrinks). No blocker.
- [WARNING] The scroll anchor sat on a Section with no rows; every other scroll target in the app is a visible element (Settings' header Text). Fixed: the id is on the header VStack; a test pins it there; moving it back fails 1.
- [WARNING] forgetSettled's body was untested (an inverted subtraction passed). Fixed: Tasks.settled names what is handed back, tested both ways; the view's line is pinned; inverting it fails 4.
- [NIT] A layout between Leave it's answer and its own re-read (onAppear, pull, project change) forgot the row before it moved. Fixed: while a Leave it is in the air a layout counts as a live read; tested; ignoring the flight fails 1, and the view passing none fails 1.
- [NIT] withAnimation ignored Reduce Motion. Fixed as SignInView does; pinned; reverting fails 1.

#### Iteration 2
Reviewer: Sonnet 5.5, blind, WHOLE-BRANCH read. Tasks 283/283 and New task 127/127 run. The 401/403 lines checked for order (after the no-answer and not-sent branches, before 2xx, nothing shadowed); the flight flag outlives the fresh read (leaving.ended comes after refreshTasks), so a layout during the flight keeps a left row released; forgetLeft re-fires onChange once and the second pass hands back nothing; every write is in a handler, never in body. No blocker or warning: converged.
- [NIT] During a flight, an OLDER left row that a layout places under Needs Your Decision stays released for that window. Declined: it needs two Leave its plus a layout inside one round trip, and the next layout clears it.
- [NIT] The scroll and forget wiring checks are source-text matches. Declined: the file's established style for view wiring (no simulator on the fleet Mac); the rules themselves are tested as functions, and CI's hosted Macs build the view.
- [NIT] A 401/403 still releases the row. Declined: harmless, the fresh read still says decision, so the row stays put, and the next layout forgets it.
