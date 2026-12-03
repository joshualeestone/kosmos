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
- `engine.phonenotify-badge-9773.test.js` (8): no source; the count asked for after the event; 0; bad values and a throwing source; a source that never answers; count down with the 10 s window and the newest winning; a change back inside the window; the gates. Mutations killed: number dropped, an event's number not counted as sent, the window removed, the gate removed.
- `server.phonenotify-badge-9773.test.js` (1, the real board): a status read sends the board's number; an event's push carries the number after it, with a control that the event moved it by one. Mutations killed: no badgeNow in the build, no builder handed over.
- Every test that injects a phonenotify sender: 132 of 132 pass.
