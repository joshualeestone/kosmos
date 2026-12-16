# dismissstall-10519: a give-up's older dismissal no longer hides a stalled delivery (kosmos#10519 item 1)

**Posture:** production

## Problem
A project keeps ONE dismissal per member, keyed on the member's counted reason. A raised give-up (`own_bound`,
`kos_refused`), a crash loop, a trust wait, a stuck sign-in or a connection Kosmos gave up on all rank above a stalled
delivery (`delivery_stall`, #10009), so when both stand the member's reason is the graver one while its row says
"Messages stuck". A dismissal of that reason made BEFORE the stall kept matching, so the stall was hidden: the row read
"Messages stuck" but stayed calm and the needs-you notice said nothing (#10060 rebase review 5, recorded on #10519).

## Change (engine/projects.js only)
- `needsDismissKey`: for a reason in `STALL_COMPOUNDABLE` (crash_loop, own_bound, kos_refused: the only reasons that
  can stand beside a stall, since status.deliveryStallOf marks idle or working cards only) on a member with
  `deliveryStall`, the key is `<reason>+delivery_stall`.
- `dismissalCovers(stored, key)`: the same key, or one way: `<reason>+delivery_stall` also covers `<reason>`. The
  quiet rule (`needsQuietBecause`).
- `dismissalStands(stored, key)`: the sweep's rule (not dropped, no gone clock): what dismissalCovers allows, plus a
  bare `<reason>` while the same reason has a stall beside it (review 1). So the stall is shown, but a long stall does
  not throw away the person's dismissal of the give-up, which stays dismissed once messages flow again.
- The sweep's narrowing (review 2): a with-stall dismissal whose stall is gone (`dismissalNarrowsTo`) stays quiet, and
  on the same gone clock as a drop (NEEDS_GONE_MS, so one flickering read does not count) it is rewritten to the bare
  `<reason>`. So the one-way cover does not last for good: the give-up stays dismissed, and a later, separate stall is
  news again, as a plain `delivery_stall` dismissal lapses (#10009). A stall back inside the window stands as before.
- `dismissNeeds` accepts `<reason>+delivery_stall` for exactly those reasons, nothing else new.

## Decisions
- Option A of the card (key on reason plus stall), not option B (fall through to `delivery_stall` when the top reason is
  dismissed): with one dismissal slot per member, B makes the stall a second dismissable reason competing for that slot,
  so dismissing it brings the give-up back, and the two alternate. Rejected also: a second slot per member (a store-shape
  change for every reader, the iPhone included).
- One-way cover: a dismissal made WITH the stall covers the same reason once the stall clears, so the give-up the person
  dismissed does not come back the moment messages flow; a bare dismissal never covers the stall, which is the point.
- Not for a question (its key carries its words, which a suffix could not be told from; the next question is news),
  `delivery_stall` itself, `other` (ranked below the stall) or `stuck_rate` (quiet on a project; a stall beside it is
  already its own reason through needsYouReasonPastUsage).
- No page or iPhone change: both read `needsYouKey` only to send it back on Dismiss (web/index.html pjNeedsNotice keyOf;
  ios BoardRoom.needsNotice), and word the row from `needsYouHere`, which is unchanged.
- Item 2 of the card (a stopped red member cannot be dismissed) is accepted, with reasons, on the card; not in this PR.

## Test
- engine/projects-dismissstall-10519.test.js, on real fleet cards (the #10009 harness): a give-up dismissed before a stall
  shows the stall (control: the bare dismissal still quiets the give-up alone); a dismissal made with the stall holds
  while both stand and once the stall clears, and the sweep neither drops it nor starts its gone clock; the cover is one
  way and only for the same reason (a crash loop with a stall is shown); the stall alone and a question keep their keys;
  dismissNeeds takes the compound only for the three reasons and refuses eleven others (the three that never carry a stall among them), older keys unchanged; a bare dismissal is not swept by a long stall (review 1; fails on the pre-review version).
  Control: 4 of the 5 fail on main's engine/projects.js (the fifth is the unchanged-behaviour test).
- The existing dismissal tests (6341, 7108, 7931, 10009, the web ones): pass. server.project-needs-dismiss-6341 fails
  identically on main on the Windows box ("a fully-sandboxed board must not enforce": an agent-environment effect).

## Weakest premise
That no other reader parses the dismissal key as a bare reason. Checked: the page and the iPhone app only echo it; the
engine compares it through dismissalCovers and dismissalStands and validates it in dismissNeeds.

## Done when
On a project, a give-up dismissed earlier and a stall that starts later show the member again in the needs-you notice;
a dismissal made then holds through the stall clearing. Covered by the test above; a live board check when it ships.
