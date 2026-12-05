---
pre_challenge: true
method: challenge-loop
branch: lostfirst-9398
diff_hash: d4903c906c647e90641daa78aed9aa10f06f6d8dcd690e13e56d128fbad503b3
validation: passed
subdir_audit: passed
timestamp: 2026-12-05T05:24:02Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Branch:** lostfirst-9398 (kosmos#9398 slice 4: a first message that a just-started Claude agent never picked up gets one Kosmos line under it, on the web page and the iPhone).
**Iterations:** 5, one blind reviewer at a time, each a fresh session reading the whole branch. Converged: rounds 4 and 5 found nothing above a nit. Round 4's nits were taken; round 5's five were not (listed below).
**Final validation:** validation helper PASSED on 2a7254fb04 at this hash (rc 0, one queued turn, run after round 5: 85 chosen test files, 1000 tests, 999 pass, 0 fail, 1 skipped, and the gates).
**Measured:** engine/chat.firstline-9398.test.js 12 of 12, server.firstline-9398.test.js 5 of 5; fixture-discipline, engine.reachable, no-name-refs, no-brand-refs, engine/selfreport.test.js, server.limitdm-5805.test.js, engine/chat.dm-delete-7614.test.js, engine/heldwarn2-7212.test.js, engine/chat.sentwatch-9398.test.js all pass. Mutations that each made a test fail, file restored after: the provider rule removed, the never-turned check loosened, the line not wired into the route, the launch time ignored, the first start taken for the newest, a person's clear counted as a launch.
**Not shown:** the line was never seen on a real board with a real never-started agent; the design shots use a sample agent whose header reads Working. The iPhone was not run: its parser already maps a row of this kind, read as code only. Whether Claude Code's prompt report fires for a "/" or "!" line is not measured, so those get no line. The record can be wrong one way: a turn whose reports never reached the board leaves no row, and the line could stand under a message that was taken; a second send then reaches the agent twice.
**Plan:** .claude/plans/lostfirst-9398.md

#### Iteration 1
- [WARNING] The rule trusted the turn record alone: a false line for an agent with missing reports, a stopped agent, or an unreadable question. Fixed: it reads the card's own never-turned fact, presence, and whether the agent is asking.
- [WARNING] Kosmos's own wake hello was treated as "Your message". Fixed: automatic rows, commands and wordless rows get no line.

#### Iteration 2
- [WARNING] The wait counted from when the message was written, so a held row released later, or a Try again, could get the line seconds after it went. Fixed: a released row records when it went, and the wait runs from the latest of the three times.
- [NIT] The sentence said the agent "had only just started", which nothing checks. Fixed: it says the agent has not started working yet. Comments that said a second send cannot double work corrected. A shell line excluded. A test renamed honestly.

#### Iteration 3
- [WARNING] Nothing tied the message to the launch the card means, so an old message under a never-turned card got the line. Fixed: only a message that went after the agent's latest launch; no launch time means no line.

#### Iteration 4
- [NIT] Clean. Taken: five seconds of slack before the launch row (the pane takes typing before its start report lands, measured 1.2 to 2.3 s); a test that the launch is the newest start the agent itself reported; a shadowed name; one more reachable case named in a comment.

#### Iteration 5
- [NIT] Clean, whole branch read. Not taken: the route's asking, account and presence arguments are tested on the function, not through the route; the account check now also runs when the thread is unreadable (harmless); the engine test relies on the store's own test rule for isolation; two wording points.
