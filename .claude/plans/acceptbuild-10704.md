# acceptbuild-10704: accept a built repeating task's build without ending its runs (kosmos#10704)

Follow-up to kosmos#10696 part 3 (#10706, on main 4c414f56f0): a repeating task can be marked built and keeps repeating.

## The gap
- Close is the person's "it is done" (#3951), and on a repeating task it ends the runs.
- Take the mark off (clearBuilt) says "not done" (#7508). It drops the landed commit (LANDED_FIELDS) and the check reports (doneWhenResults, #8464), and records `unbuilt`, which taskchat counts as going backwards.

## Decisions
1. **Engine:** a new `tasks.acceptBuilt(projectId, n, { person })`. It drops BUILT_FIELDS only (withoutBuilt). The landed commit, the check results and builtNotes (kosmos#10697) are kept. It records the new taskchat kind `build-accepted` ({ person: true }).
   - It refuses: no task (404); a closed task (409); a task that does not repeat (400, "that task does not repeat, so its build is accepted by marking it done"); a call not from the person.
   - An unmarked task is { ok, changed: false } and records nothing, as clearBuilt does.
   - Rejected: reusing `unbuilt` with a reason. `unbuilt` reads as "going backwards" in taskchat's progress notes, AGENT_ROW and the activity words; the card asks that the chat record it as accepted.
2. **Route:** the existing POST /api/project/<id>/task/<n>/built takes `accept: true`, as it takes `clear: true`.
   - Not from the screen: 403 "only the person accepts a build, from the task's page" (advisory, as the screen check is everywhere).
   - No new route, so AGENT_TOKEN_ROUTE_PATTERNS is unchanged. Holders are re-synced on a change, as for a clear.
   - Rejected: a new /accept route (a second route list to keep in step, for one flag).
3. **Words:** `build-accepted` is "You accepted the build; it keeps repeating" in engine/taskactphrase.js, the page's tkActPhrase and the iPhone's TaskPageLogic activityPhrase (the Swift test runs the page's function on the engine test's EVENTS).
4. **Page:** on the task page, an open, built, repeating task shows "Accept the build" beside "Mark as done" (.tkstate). On any open repeating task, the note under the head says that marking it done ends its runs.
5. **Tests:** an engine test that accept keeps the repeat, the commit and the results, with clearBuilt (which drops them) as the control; the refusals; and the route's screen-only refusal. A browser check for the page control, with a control: a built one-off task shows no Accept, and the button is gone after the press.

6. **What the accept keeps and what it lets go** (challenge-loop round 1):
   - The delivered files and their fingerprints are in BUILT_FIELDS, so they go with the mark, as clearBuilt drops them. The next build sends its own files. Rejected: keeping them, which would make the next mark's file logic (replaced, withdrawn) read the accepted build's files as this one's.
   - The check results stay as the task's record, but the accept stamps `buildAcceptedAt`, and checkCounts counts a report made at or before it as not reported. Without this, the next run's agent could mark built with no note on checks that were met against the accepted build, past the #5705/#8464 gate. A report with no time counts as the earlier build's. The same words reported again after an accept are written as a new report (setCheckResult), so an agent can re-report a check unchanged. The page and the CLI still show the old reports with their dates.
   - A non-boolean `accept` is refused (400) rather than falling through to a mark.
   - After the press the button is hidden, so focus goes to the page's top (tk-back), as the close does.

7. **Where else the accept shows** (challenge-loop round 3):
   - The web row and check lines count a report made by the time of the accept apart ("reported before the build was accepted"), as the gate does. The gate's refusal says the reports were about the build the person accepted.
   - `buildAcceptedAt` is never cleared, on purpose: a report made by then was about the accepted build whatever the task does later (its repeat taken off, a clear, a reopen). Clearing it with the repeat would let old reports pass a later bare mark, the gap this closes. A report made after it counts as always. (Review round 6.)
   - Left for follow-up cards, not this PR: the iPhone control, its runs note and its counts (kosmos#10724); both CLIs' counts, the holder's words after an accept, and the kept commit's "Saved as change" line on the next build's row (kosmos#10725). The commit is kept because the card asks for it.

## Weakest premise
After an accept the task has no builtAt, so a later close reads closedHow 'unbuilt' ("without being marked built") unless its commit is on a remote. That is true of the current mark and not of the history. It is left for a follow-up card (kosmos#10725), not changed here: closedHow is read from the mark at close (kosmos#8552), and changing what it reads is its own decision.

## What would change it
If Kitty or the person wants agents to accept too (for example a supervisor agent), the route's screen-only refusal becomes a membership check like the mark's.
