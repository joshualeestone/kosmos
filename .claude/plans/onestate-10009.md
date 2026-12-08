# onestate-10009: one agent state that the agent's page and a project's members both use

**Posture:** production

## Finished looks like
1. A project's member row and the agent's own page show the same state word and state class for the same agent at the same moment, read once from the board poll's card (agentStateOf), with the projects poll's reading used only when there is no card or the board reading is more than 15 s behind it.
2. The project's own rules still hold: #6341 quieting (paused, dismissed, silent room), #5688 (a counted red row is red), #3212/#3991 (a member we cannot reach keeps its "?" badge and screen-reader sentence), #8719 (an untied window is flagged and never red here), #7916 (held only by the engine's rule).
3. The member rows repaint on the board poll, the same tick that repaints the agent's page.
4. A test drives both views from one reading.

## Measured (main)
The member row read /api/projects on its own 5 s timer, from its own snapshot, and dropped the fields that name a state exactly (deliveryStall, neverTurned, reportsMissing, disruption.cause, modelName); stopped agents (on /api/status only) read "We cannot see this agent". The browser check's fixtures differ in 10 of 14 agents on main.

## Shape (decided)
- Page: agentStateOf (the card, with the stale-sample rule), memberWithOneState (the card's ONE_STATE_FIELDS laid over the member; the projects poll's needsYouHere/needsYouKey kept only while it agrees on the counted reason, else the member is pjPending and the needs-you notice waits for the next projects poll; an untied window is quiet and borrows neither its words nor a project; a member not on the live roster keeps the engine's quiet), memberPresent and boardReadingStale (one presence and freshness rule for the row and the notice), pjRepaintOnBoardPoll (paintOneProject and the Settings members list, from the board poll's tick).
- Engine: members carry deliveryStall (tie-gated) and needsYouReason names it 'delivery_stall', so "Messages stuck" is counted, quieted and dismissed like any other red; a member not on the live roster is quieted in a room silent for a day.
Rejected: repainting only the member rows and notice (it fights the #3923/#5688/#762 source pins that expect them in paintOneProject); quieting every out-of-step row (a stopped agent never comes in step, so it would be calm for good while its page is red).

Weakest part: a board poll that regularly answers more than ~15 s late can make a row alternate between the two readings, and the board-poll repaint doubles the project page's repaint rate; both carded as #10059 (the review loop stopped at its 8-round cap). The iPhone: this change gives delivery_stall its sentence in the room and Tasks tables (BoardRoom.swift, TasksLogic.swift, the two #10057 names); the phone's Today (engine/cardlabel.js reasonOf, ios/Kosmos/TodayLogic.swift) still words a stalled agent as "other" until #10057, decided, so Today's reason list and its counts (server.todayreason-7030, LogicTests) are not touched here.

## Tests
- web.onestate-10009.test.js (13): every branch of memberWithOneState and memberPresent, lifted from the page, on real fleet cards and real projects.list member rows; arms fail on the earlier rounds' pages.
- engine/projects-stall-10009.test.js (6): deliveryStall carried and tie-gated, quieted in a silent room, its own reason with a dismissal that holds and hides nothing else, an off-roster member quieted in a silent room; each fails without the engine change.
- docs/browser-checks/render-onestate-10009.js (gated): fourteen agents painted through the board poll's own repaint into the real #pj-one-agents and the agent page's pill, plus the notice; pins that tick calls the repaint. Control: main's page has 10 apart.
- The #3991 source pin in web.pill-remembered-3958.test.js now requires the stopped-member dot condition.
- 983 related tests pass (pjMember, pjNeedsNotice, paintDetailState, NEEDS_REASONS and engine projects suites, fixture-discipline, engine.reachable).

## Rebased onto main, 2026-12-08 (one commit on main; the 13 reviewed commits squashed)
- Conflicts: main's kos_refused (#10454) beside delivery_stall in six places; both kept, kos_refused first (its ownBound arm returns before the stall check, as before). The one content line that changed against the reviewed diff: NEEDS_REASONS now lists kos_refused before delivery_stall.
- Rebase review (blind, one round): WARNING memberInStep had no kos_refused arm (main's gap, met here) -> fixed, with a test over every counted reason and a control; WARNING Today stays "other" -> decided above; WARNING needsYouQuiet on an absent member -> its comment and test now say it means "quiet IF its card is red"; CONVENTIONs (this plan line, tasks.js waitingOnOf comment) and NITs (README count, a precedence test) taken. Left: the browser check's fixture using needsYouHere 'error' and its vinny message (a page check this box cannot run).
- Known on Windows, not this change: server.todayreason-7030.test.js fails 7 of 10 on plain main here too.
- Rebase review 2: WARNING the every-reason test checked one way only -> both ways now; WARNING a stall beside a raised ownBound words the notice by the ownBound while the row says "Messages stuck" -> decided (the ownBound is graver and actionable) and said in needsYouReason. NITs taken: the needsQuietContext comment, the plan counts. Left: memberInStep holds own_bound and kos_refused alike for up to one projects poll (heals on the next), the browser-check fixture shapes (this box cannot run it).
- Rebase review 3: WARNING a stopped member listed only from its board card was offered a Dismiss the engine never re-checks while it is off the live roster -> no Dismiss on such a row (Open stays), tested with a control in web.project-needs-you-5688.test.js. NITs taken: the overlay takes restartFailed only from a tied card (the engine's gate); the both-ways comment says what it catches. Left: the browser-check fixture shapes; the crumb focus on repaint goes to #10059 (repaint rate). server.test.js could not finish on this box (hung after start, stopped); it is in the Windows CI selection.
- Rebase review 4: WARNING an "elsewhere" dismissal stored while a member was present still quieted it after it left the live roster (the sweep never judges an absent member), hiding the red its card now draws -> the dismissal holds only while the member is present (engine), tested with a control; the page test no longer expects a dismissed quiet for an absent member. NITs taken: deliveryStall read with `in` like its siblings; the out-of-step fixture uses a real reason (trust) instead of 'error'. Left: the browser-check vinny wording (this box cannot run it).
