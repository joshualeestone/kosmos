# pushbadge-9773: the iPhone icon number rides every push, and a change goes alone

Card: kosmos#9773 (board half; the relay half is kosmos-relay branch pushbadge-9773). Stacked on `iconbadge-9745` (PR #9759, Angel): it uses that PR's count (`phonenotice.badgeOf(counts.waiting)`), its `noticeCounter`, and `buildStatusBody({ after: true })`. Count agreed with Angel 12-02 23:25 (m8970, m8971).

## Change
- `engine/phonenotify.js`:
  - `setBadgeSource(fn)`: server.js's count after an event.
  - `happened()` passes every gate as before, then, when a source is set, waits at most `BADGE_WAIT_MS` (3 s) for the number and sends the push with `badge`. It still returns at once. With no source, the push is sent at once with no number, as before.
  - `badgeNow(n)`: a status build's number. When it differs from what the phones last got, it is sent alone to `POST /v1/mac/badge`, at most once per `BADGE_EVERY_MS` (10 s), and the newest wins. An event push's number counts as sent. It passes the same gates (available, no-push, the switch on with a token, Kosmos+ live) and does nothing on a board with no badge source.
- `server.js`:
  - The badge source is `noticeCounter.count(eventAt, () => statusBuilder({ after: true }), deadline)`, then `badgeOf`.
  - `statusBuilder` is the request handler's `buildStatusBody`, set on each request. Before the first request, a push goes with no number.
  - `buildStatusBody` calls `phonenotify.badgeNow` on every build: the status route, the notice route, and a push's own count.
- Tests that count sends through a booted board (`server.phonenotify-718`, `-gate-718`, `server.projmute-7210`, `server.rename-push-4421`) set no badge source, so their counts stay theirs.

## Review 1 (sonnet): 1 BLOCKER, 5 WARNINGs, 4 NITs
- **BLOCKER FIXED:** an event's own count runs a status build, whose `badgeNow` sent a badge-only push before the event's push (two pushes per event). Now, while an event is counting and for `BADGE_SETTLE_MS` (2 s) after it, a status build's number is not sent alone; the event's push carries it.
- **W FIXED:** a build that began before an event (or joined a capture that did) could send an older number after the event's. `buildStatusBody` passes when it began, and the settle rule above drops it. A number waiting for the 10 s window is dropped when an event carries a newer one.
- **W FIXED:** a send the coordinator did not take (no answer, 5xx, 429) no longer counts as had. Its number is sent again at the next build, for both the badge-only push and an event's push.
- **W FIXED:** a board whose gates refuse every push read its state files on every status build. A refusal is now remembered for `BADGE_BLOCKED_MS` (5 s).
- **W, DECIDED, not changed:** a badge-only push obeys the master switch, no-push and Kosmos+, but not the per-kind switches or project levels. The icon mirrors the Dock, and the Dock counts regardless of which kinds buzz the phone. A person who wants no number turns the Dock count off, and the number is then 0. Weakest premise: someone with every kind off may expect no pushes at all, but a badge-only push shows nothing and makes no sound.
- **W FIXED:** the gates are read again when the count is in, so a person who switched notices off while it counted gets nothing (the caller is told it is settled). An ack for an event still counting waits for that event, so it never overtakes it.
- **NITs FIXED:** a throw in the delayed send now tells `onResult(false)`, and the joined comment is split back onto two lines. **NOT CHANGED:** the number lives only in memory, so a board restart sends the current number once (including 0); that is harmless and silent.

## Review 2 (opus): 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 5 NITs
- **W FIXED:** a number waiting for the 10 s window could go while an event counted, or after an event whose count came back empty. Now an event that begins clears any waiting number (not only one whose count came in).
- **W FIXED:** a number a guard dropped (an event counting, or just happened) was gone for good if nothing read the board again. Now the board counts again once the event has settled, a fresh build begun after it, and that number goes through the same rules.
- **W FIXED:** a clock stepped back held the event time in the future, which silenced badge-only pushes for the size of the step. Now an event time more than the settle time ahead is brought back to now, and so is the remembered refusal.
- **CONVENTION FIXED:** a comment said the payload was built at once while it was built after the count. It is now built at once (its `at` and fields are the event's), and only the number and the re-read credential are added later.
- **NITs FIXED:**
  - `server.js` stamps a build's start with phonenotify's clock, `now()`, so the two compare.
  - The builder is handed over only by the two routes that count, not by every request.
  - The in-flight count cannot go below 0.
- **NITs NOT CHANGED:**
  - `happened()` still returns true, and logs "sent", before a delayed send. The caller is told the result through `onResult`.
  - The build's start, not its capture's, is what is compared. A slow capture joined more than 2 s after an event could still carry an older number, until the next build.
  - An older coordinator answers 404 to `/v1/mac/badge`, which the board logs at most once per 10 s per change, until the relay half is deployed.
- **Also removed:** a guard in the timer that repeated what clearing on event start already does. Mutation showed it could never decide anything.

## Review 3 (sonnet): 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 3 NITs
- **W FIXED:** every event cost a second status build about 2 s later, because its own build was dropped by the counting guard and so set off a recount. A build dropped while an event counts now sets off nothing (that event's push carries a number counted after it). Only a build that began before the event, with a number the phones do not have, is counted again.
- **W FIXED:** a number that did not reach the phones (an untaken send, or an event whose count came back empty) waited for the next status build, which may never come with the window closed. Now it is counted again on its own, at most `BADGE_RETRIES` (3) times in a row; a taken send resets the run.
- **W, NAMED, not changed:** each push now waits for a status build, up to 3 s. That is the cost #9759 already accepts for its notice route, and the plan's intent. A needs_you is not shortened: one rule for every kind keeps one number.
- **CONVENTION FIXED:** the badge source's comment now says `eventAt` is phonenotify's clock and the deadline `Date.now()`, the same clock on a board.
- **NIT FIXED:** the kind's own switch is read again when the count is in, as the master switch already was.
- **NITs NOT CHANGED:**
  - The recount calls `badgeNow` again after the build has already called it. That changes nothing, and it is kept for a source that does not call it; the comment says so.
  - A board restart sends its number once (already named under review 1).

## Review 4 (opus): 3 BLOCKERs, 4 WARNINGs, 1 CONVENTION, 6 NITs
- **BLOCKERS FIXED, all three in tests that read this file as text, which my test runs had left out:**
  - `engine/stallpush-7212.test.js` pinned the old single send line. Its pin now asserts that onResult is read once and that both sends pass it on.
  - `engine/installid-senders-5995.test.js` refused a second `installId:` line. The delayed send now builds its body through `payload()` again, with the event's own time passed in, so `addressed()` stays the one place.
  - `engine.reachable.test.js` found `resetBadgeForTests` unexcused. It now has an EXCUSED entry naming this card.
  - From now on, every test that reads `phonenotify.js` or the server's wiring as text runs with the phone tests: 22 files.
- **W FIXED:** a failed send restored the number before it. Two sends failing in turn could restore a number the phones never got, after which that number never went. A failed send now leaves the number unknown.
- **W FIXED:** a build that began after an event, and finished before the event's own count, had its newer number dropped for good. Numbers seen while an event counts are kept, and one unlike the event's is counted again once the event settles. (Control: the same number is not.)
- **W FIXED:** the review 2 arm could pass by the review 3 retry. Its event count now gives a number, so only the settle-time recount can pass it.
- **W, NAMED, not changed:** a badge-only push and an event push carry no order mark. If the coordinator or Apple delivered them out of order, the phones could end on the older number until the next change. Fixing that needs a sequence number in the relay too; the window is under a second, and the next change or app open corrects it.
- **CONVENTION FIXED:** the header now lists the icon number among what leaves the Mac, and `payload()`'s badge parameter is used.
- **NITs FIXED:**
  - The project level is read again when the count is in.
  - onResult is told at most once.
  - A recount armed after a clock step back is clamped too.
- **NITs NOT CHANGED:**
  - `happened()` logs "sent" before a delayed send.
  - The last request's builder is held until the next one. It holds no request data, only the closure.
  - The hand clock and the fake timers move by different amounts in some arms, which is harmless where they do.

## Review 5 (sonnet): 0 BLOCKERs, 0 WARNINGs, 2 CONVENTIONs, 5 NITs
- **CONVENTION FIXED:** comments in the code and test titles carried the review round that produced them ("Review 3: ..."). That history belongs here, so each comment now states only the reason, and the labels are gone from the code and the new test file.
- **CONVENTION FIXED:** a comment said the event's fields were taken at once while they were read when the push went. They are now copied at once, and a test shows a caller changing its event meanwhile changes nothing sent.
- **NITs FIXED:**
  - The ack comment says it goes after its event's send has STARTED.
  - The status route's builder line is shorter, so `engine/status.snapshotunheld-7693.test.js`'s 700-character window keeps its slack.
- **NITs NOT CHANGED:**
  - `pushableState()` repeats the gate list. The three copies already differ on purpose: an event also checks its kind and project, and a badge-only push does not.
  - The 5 s refusal memory schedules no retry. That is the "a status build happens soon" premise again: the next build after 5 s sends it.
  - The retry run is shared between events and badge-only sends, and only a taken send with a number resets it. It is still bounded, and it is named here.

## Review 6 (opus, whole branch): 0 BLOCKERs, 0 WARNINGs, 1 CONVENTION, 5 NITs
- **CONVENTION FIXED:** the comment said only builds begun after the event were counted again, but every number seen while it counted was kept. A poll begun before the event now adds nothing. The arm has a third case for it (an older poll with a newer number: no second count), and a mutation back to keeping every number is killed.
- **NITs FIXED:**
  - A send that throws leaves the number unknown, on both paths.
  - The server comment says which builds are begun after their event.
  - `engine/needsyouack-8024.test.js` turns the badge source off like the other four booted-board sender tests.
  - The test header's untested bullet is gone.
  - The gate comment sits by the gate.
  - A source pin now holds the badge source's `build({ after: true })`, which no behaviour arm can tell from a plain capture.
- **NIT NOT CHANGED:** `fleet.install` in the server test keeps no handle to restore. The file has one test and its sandbox goes with it.

## Review 7 (sonnet, whole branch): 0 BLOCKERs, 1 WARNING, 1 CONVENTION, 4 NITs
- **W FIXED:** the event path's failure handling (unknown on a failed or thrown send, onResult once) had no behaviour test. Three arms now, each killing its mutation.
- **CONVENTION FIXED:** one comment still described a past defect; it now states the reason.
- **NITs FIXED:** the retry comment says it bounds only the board's own retries (status builds still send once per window), and the Tests counts are refreshed.
- **NITs NOT CHANGED:**
  - Empty counts before the first status request spend the shared retry run. It is bounded, and the first status build resets the picture.
  - An event push and a badge-only push may be under 5 s apart. Checked on the relay half: its 5 s refusal applies to badge-only pushes alone, so this cannot draw a 429.

## Review 8 (opus, whole branch, the last round allowed): 0 BLOCKERs, 2 WARNINGs, 2 CONVENTIONs, 5 NITs
- **W FIXED:** a status build that joined a gather begun before an event was judged by its own start, so it could send an older number after the event's. `engine/status.js` now marks each snapshot with when its capture began (`gatheredFrom`, not enumerable), and the build passes the earlier of the two. Held by source pins, because no behaviour arm can stage a shared tmux gather.
- **W FIXED:** two cases where a number counted after an event went nowhere.
  - The event was dropped by its kind switch or project level while it counted: its number now goes alone once the event settles.
  - The event's own count was empty while a later poll saw a number: that poll's number is now counted again even when the retry run is spent.
- **CONVENTIONs FIXED:** `BADGE_EVERY_MS` names the coordinator's 5 s bound, and the retry comment says the count comes once the event settles while only the send waits for the window.
- **NITs FIXED:**
  - A send that throws now sets off a count, like a failed one.
  - An ack that waited for its event reads the token as it is when it goes.
- **NITs NOT CHANGED:**
  - `statusBuilder` probably keeps the last request's closure scope alive until the next request. That costs memory and holds no state.
  - `happened()` logs "sent" before the delayed path decides. Its callers' bookkeeping is harmless either way.
  - One arm leaves a real 1 ms timer that `beforeEach` clears.
- **Arms added:** a kind switched off while counting still gives its number; an empty event count counts a later poll's number; a thrown badge send is counted again; an ack's token is read when it goes. Each kills its mutation.
- Every phonenotify reader and every snapshotUnheld reader (24 files): 363 of 363 pass.

## Convergence
Not converged: round 8 still found WARNINGs (fixed above), and 8 rounds is the cap with no BLOCKER open. Each round's findings were fewer and narrower (1 BLOCKER and 5 WARNINGs in round 1; then rounds of edge cases in the retry and settle rules). The proof records `converged: false`.

## Rejected
- **Sending the event at once and following with a badge-only push.** That is two pushes per event, and the second at Apple's low priority, which Apple may hold.
- **A remembered number.** Review 1 of #9745 caught exactly that: one too low.

## Weakest premises
- That a status build happens soon after the count drops. Nothing reads the board while both the Mac window and the phone app are closed, so an agent that stops waiting then leaves the icon high until the next push or app open.
- That waiting up to 3 s on a push is acceptable. Measured on #9745: the count takes 0.36 to 0.52 s on the fleet board.

## Not tested here
- A real phone, which needs a TestFlight build and the relay half deployed.
- The `after: true` in the badge source is not pinned by a behaviour test: the fake tmux seam shares no capture, so a mutation that drops it stays green (#9745's own source pin covers its notice route only).

## Tests
- `engine.phonenotify-badge-9773.test.js` (31 arms now; the first 8 were): no source; the count asked for after the event; 0; bad values and a throwing source; a source that never answers; count down with the 10 s window and the newest winning; a change back inside the window; the gates. Mutations killed: number dropped, an event's number not counted as sent, the window removed, the gate removed.
- `server.phonenotify-badge-9773.test.js` (2: the real board, and a source pin on `after: true`): a status read sends the board's number; an event's push carries the number after it, with a control that the event moved it by one. Mutations killed: no badgeNow in the build, no builder handed over.
- Review 1 added 6 arms: an event's own build sends nothing alone; an older build is not sent after an event (control: a later one is); an untaken number is resent (control: a taken one is not); the gates read again; an ack waits for its event; a waiting number dropped by a newer event. Mutations killed for each: the counting guard, the settle rule, the done restore, the second gate read, the ack wait, the pending drop.
- Review 2 added 3 arms: a waiting number during and after an event; a dropped number counted again after the event settles; a clock stepped back. Mutations killed: the clear on event start, the recount, the clock clamp.
- Review 3 added 6 arms: one count per event; an untaken number counted again (control: a taken one is not); retries bounded; a taken send resets them; an empty event count counted again; a kind switched off while counting. Mutations killed: the recount on an event's own build, the retry on failure, the retry cap, the reset, the empty-count retry, the kind re-read.
- Review 4 added 4 arms: two failed sends leave the number unknown (mutation back to the old restore: killed); a newer number seen while an event counted (control: the same one); a project muted while counting; a delayed push keeps its event's time. Also killed: dropping the seen-number recount, the level re-read, the event time, and the settle recount (now reachable only that way).
- Review 7 added 3 arms on the event path: an untaken event push (onResult hears false once; its number is sent again); a sender that answers twice with a throwing onResult (told once); a sender that throws (false, and the number not counted as had). Mutations killed: no unknown on failure, no once-guard, no unknown on throw.
- Every test that reads or drives phonenotify (22 files, including the reachability test): 325 of 325 pass.
