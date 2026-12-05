# leftovers-10032 (kosmos#10032, the leftovers of #10029)

Stacked on `unsure-10029` (#10029), which is stacked on `removereply-7451` (#10030). Open the PR only after both land: rebase onto main, then write the proof.

## Items
1. **The card after a Windows restart whose close may have landed: left as it is (decided).** `disruption.fail` was rejected because a Windows row has no pane-side clear for a failed record (remove.js says status reads it paneless), so a "did not finish" mark could outlive the agent coming back. The route already says "It may have closed anyway, so restart it again". Weakest premise: that comment, not measured.
2. **Trust & Restart: built.** `trustRestartAnswer` in server.js: a written (not already there) trust plus an unfinished restart answers "Its folder trust is saved. <reason>", without "Nothing was changed." / "Nothing has changed.". decline-imports shares `savedThenWhy`.
3. **A throw after the taskkill: built.** `sessionOps('win32').endSteps` delegates by hand and sets `mayHaveClosed` once the taskkill step is handed out; `finally` closes the inner generator when a driver gives up.
4, 5. **Nits left alone:** no input reaches either today.

## Review
Rounds 1 to 3 (subagents). Round 1: sandbox "Nothing has changed." spelling, lowercase reasons, `.return()` forwarding. Round 2: decline-imports and "has" tail pins, taskkill base name. Round 3: `its-bot` re-casing, route-level pins. Round 3 had nits only.

## Tests
server.trust-restart-fallback-2129, server.decline-imports-8039, engine/remove.win32-restart-3431, engine/accountmove-6173, engine/remove, engine/win32stop, server.switch-account-1373: all green locally (macOS). Each fix has a control that fails with the fix off.
Round 4 (12-05): the codex arm read an entry already there as a new save (fixed: trustCodexFolder answers true/false, the arm passes `already`); the before-taskkill control goes through the setLive seam (kept, comment says why: byNameAsync never rejects).
Round 5: the claude arm said already when only the `also` key was new (fixed: `already && !also`); "what is left of this agent..." stayed lowercase (fixed); no behaviour test for the codex arm (added, with a mutant that fails it); the person-home skip returned undefined (now false).
Round 6: no BLOCKER, no MAJOR. Three NITs kept: a display name starting "the "/"our " is shown in sentence case at the start of the sentence (ordinary English); a seam runner that throws synchronously reads as may-have-closed (test seam only); class1-autohandle's log line still carries the restart's own sentence (a log, no person reads it).
