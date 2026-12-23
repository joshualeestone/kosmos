# dmbadge-11757: the last agent opened shows its unread count again once its chat is left

Card: kosmos#11757. Owner: Mona Lisa.

## Finished looks like
Open an agent's chat, go back to the board, the agent replies: its card and list row show the red count, the org
node says it, and the Messages total includes it. While the chat is on screen, nothing changes: no badge for the agent
being read.

## The change
`CURRENT` stays set after the chat is left (only the remove flow clears it), so "the agent being read" now means
`CURRENT` AND `#panel-detail` on screen, the same test the poll uses before `paintTalk` (which is what clears the
count and fires /seen). Applied at the three places that decide it for what a person sees or hears:
- `dmBadge` (card, list row, org node badge)
- `paintOrg`'s `dmAria` (the org node's spoken count; the browser check pins it equal to the badge)
- `tick`'s `dmTotal` (the Messages total, which its own comment says must agree with the badges)

The expression is inline at each site, not a helper: `dmBadge` is lifted alone by five test files, and a helper would
break those isolated lifts (web/index.html helper-delegation lesson).

## Rejected
- Clearing `CURRENT` on leaving the chat: refreshAvatar, the mute paint, drafts, rename following and more read it.
  The card's author recommended the narrower fix for the same reason.
- Moving `ringNewAgentMessages` (the page's new-message pop) too. Its comment now says so. The Mac notice rings for exactly the agent the page
  leaves out (#9827, pinned by native-app.macnotice-9827.test.js), so moving the pop alone sounds twice for one
  message. Whether the pop should sound for the last agent opened is a separate question; noted on the card.

## Weakest premise
That `#panel-detail` shown means "reading" and hidden means "not". Every tab change sets it (`PANELS.forEach` in
showTab). Where the board's rows sit beside an open chat, the chat really is on screen, so hiding that agent's count
there is still right. It is the panel half of the poll's gate before paintTalk; the poll also waits for a front tab
and no send in flight, so in a background tab the count stays hidden while unread builds up, as on main.

## The read that has not landed (round 1)
Known and accepted: the mark moves to "answered" when the browser hears the answer, a little after the server handled
the read, and a refused read (a 500) counts as answered. A poll in that gap has a real count zeroed for one poll; the
next poll shows it. Better that than a count already read flashing back.

Hiding the count for CURRENT also covered a poll asked before the read (POST /seen) was answered: it carries the count
from before. Once the chat is left, nothing hid it, so a count already read showed for one poll. `DM_SEEN_LANDED`
records per agent when its read was answered, and `dmSeenStale` zeroes that agent's count in any answer asked before
then, right after `LAST = data.agents` and before any reader (the Mac notice included). A reply that really arrived
in that window shows on the next poll. Round 2: while a read is on its way the mark is 15 s ahead (DM_SEEN_WAIT_MS),
not forever, so a read that never answers stops hiding a real count; only that read's own answer replaces its mark,
so an older read cannot shorten a newer one's wait; a poll asked after the mark retires it. Round 5: a mark further ahead of now
than the wait means the clock went back after the read, so it is dropped rather than hiding a real count until the
clock catches up.

## Checks
- web.dm-badge-2863.test.js: new arms (left chat shows the count; no panel in the page shows it; control: chat on
  screen hides it) and a source pin that all three sites read the panel. Control: the leave-chat case on main's
  dmBadge answers HIDDEN, on this branch shown.
- render-dm-badges-2863.js: the suppression arm now reads ada with the chat shown (hidden) and hidden (shown).
- Every test file that lifts dmBadge, paintOrg, tick or ringNewAgentMessages.
- render-dmbadge-left-11757.js (new, a real board and real replies, Angel's suggested flow): no chat opened shows "1"
  (control); the open chat reads them; left by the Agents tab and by #detail-back the card shows "1" and Messages 1;
  reopening reads it. 12/12 on the branch; on main T and B fail in both schemes (no badge, Messages 0, server 1).
  The back press is #detail-back's own click: at 1200px in this look neither back control is visible, and the round
  #d-crumb-back presses #detail-back itself.
