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
  not throw away the person's dismissal of the give-up, which stays dismissed once messages flow again. And the mirror
  (review 4): a bare `delivery_stall` dismissal stands while a compoundable reason is raised beside the stall.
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
- Review 3, what is SAID (`needsShownAs`): when the person's bare dismissal of the reason is what the stall broke through,
  the member's `needsYouHere` is 'delivery_stall' ("messages are not getting through"), not the give-up sentence they
  already dismissed; its key stays the with-stall key, so one Dismiss covers both. With nothing dismissed, the graver
  reason is said, as #10009 decided. Rejected: wording the compound on the page and the iPhone (two surfaces and their
  gates, for words both already have under 'delivery_stall').
- Review 3, the other half: a with-stall dismissal also covers 'delivery_stall' once the reason clears (the person saw
  and dismissed the stall), and narrows to it on the same gone clock, so a later give-up is news.
- No page or iPhone change: both read `needsYouKey` only to send it back on Dismiss (web/index.html pjNeedsNotice keyOf;
  ios BoardRoom.needsNotice), and word the row from `needsYouHere`, whose values are all ones they already word
  (web PJ_NEEDS_WHY.delivery_stall, iOS needsWhy["delivery_stall"], #10009/#10057).
- Left (review 3 NIT): the page's memberInStep does not compare the stall for the three compoundable reasons, so for up
  to one projects poll (about 5 s) a Dismiss can send a key from before a stall began; the row then comes back once.
  Self-correcting, and a page change; not in this PR. And the mirror (review 6): for a member shown as
  'delivery_stall' under a with-stall key, memberInStep compares only the stall, so a reason that cleared between polls
  still counts as in step and the compound key is sent; the engine covers it (dismissalNarrowsTo), so the outcome is
  right. Both directions are one page follow-up: compare both halves for the three compoundable reasons. Recorded on
  #10519 when the PR opens.
- Item 2 of the card (a stopped red member cannot be dismissed) is accepted, with reasons, on the card; not in this PR.

## Test
- engine/projects-dismissstall-10519.test.js, on real fleet cards (the #10009 harness): a give-up dismissed before a stall
  shows the stall (control: the bare dismissal still quiets the give-up alone); a dismissal made with the stall holds
  while both stand and once the stall clears, and the sweep neither drops it nor starts its gone clock; the cover is one
  way and only for the same reason (a crash loop with a stall is shown); the stall alone and a question keep their keys;
  dismissNeeds takes the compound only for the three reasons and refuses eleven others (the three that never carry a stall among them), older keys unchanged; a bare dismissal is not swept by a long stall (review 1; fails on the pre-review version).
  Review 2: a with-stall dismissal narrows once the stall stays gone, and a stall back inside the window stands.
  Review 3: the stall that breaks through is said as the stall (control: with nothing dismissed the give-up is said);
  a with-stall dismissal covers the stall once the give-up clears, then narrows to it. Controls, re-run at review 3:
  9 of the 10 fail on main's engine/projects.js (the tenth is the unchanged-behaviour test); each review's new tests
  fail on the version before it.
  Review 4: a dismissed stall is not swept by a give-up raised beside it. Review 5 GUARD: deliveryStallOf returns null
  for needs_trust, connection_lost and auth_failed cards, and its idle-or-working rule is still in its source; the
  control widens that rule in a copy of status.js and the guard fails, pointing at STALL_COMPOUNDABLE.
- Not tested (review 5 NIT): the sweep's race guard for the new 'narrow' write; it reuses the existing per-member
  re-read check (a Dismiss pressed between the sweep's read and write is not overwritten), unchanged. Nor the one shared
  gone clock for both halves of a with-stall dismissal (a half gone for less than the window can be narrowed away when
  the other half returns as it leaves; a later return of it is then shown a little sooner): a deliberate trade-off, in
  the sweep's comment.
- The existing dismissal tests (6341, 7108, 7931, 10009, the web ones): pass. server.project-needs-dismiss-6341 fails
  identically on main on the Windows box ("a fully-sandboxed board must not enforce": an agent-environment effect).

## Weakest premise
That no other reader parses the dismissal key as a bare reason. Checked: the page and the iPhone app only echo it; the
engine compares it through dismissalCovers and dismissalStands and validates it in dismissNeeds.

Upgrade effect (review 5): someone who, before this ships, dismissed a row while a give-up and a stall both stood has
the bare key stored (they meant both). After it ships, that member shows once more as "Messages stuck" until dismissed
again, which stores the with-stall key. One extra row, once, and it says something true.

## Done when
On a project, a give-up dismissed earlier and a stall that starts later show the member again in the needs-you notice;
a dismissal made then holds through the stall clearing. Covered by the test above; a live board check when it ships.
