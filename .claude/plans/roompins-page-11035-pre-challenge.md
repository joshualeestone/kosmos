---
pre_challenge: true
method: challenge-loop
branch: roompins-page-11035
diff_hash: a4107167e942c68ac548138c6304cc75ee2bdbff05cdcd983c0f92d5f4e85bff
validation: "web.roompins-11035 14/14; render-room-pins-11035 206 checks in light and dark at desktop and phone; render-msgref-4631, render-msgdelete-7614, render-room-archive-7365, render-room-block-8631 (90), render-head-row (10), render-room-msgbox-2806, render-unread-edge-3743, render-composer-giphy-10648, render-kept-post-10782, render-signin-visible-3892 (142), render-dm-reactions-3650, render-room-reply-3745 all pass; every browser-checks-*.test.js lint, fixture-discipline, web.consolidated-980, web.room-761, reason-grep 7/7, mobile-shots tests 21/8/3 pass. Controls: each round's new checks fail against the page before that round's fix (round 1: 24, round 2: 13, round 3: 6 of 9, round 4: 4, round 5: 2 unit)."
subdir_audit: "web/index.html, web.roompins-11035.test.js, docs/browser-checks (render-room-pins-11035.js, render-msgref-4631.js, render-msgdelete-7614.js, mobile-shots.js, gated.txt, README.md), browser-checks-reason-grep.test.js"
timestamp: 2026-12-14T01:54:48Z
iterations: 6
converged: true
---

# Challenge loop: roompins-page-11035 (kosmos#11035 slice 2, the room page's pinned strip)

Design: reviewed by Mona Lisa on the shots (four points, all taken) and approved at 2040d56b89, with her ruling to keep the 32px pin lines on a phone. Slice 1 (the server and CLIs, Ice Cream Kitty) merged as #11041; this branch is rebased onto main after it.

## Iteration 1 (Opus, blind)
[BLOCKER] The last room's strip stayed after a room change, and its Unpin acted on the new room. **Fixed:** pjWinReset calls pjPinsReset (lines, open state, Undo, timer); the strip records the room it was painted for and a click on a line from another room does nothing.
[WARNING] The post's words were hidden from a screen reader by an aria-label on its button. **Fixed:** the button's name is its own words; aria-expanded carries open or closed.
[WARNING] Focus fell to the page after Unpin, Undo and the Undo timeout. **Fixed:** Undo is shown at once and focused; Undo focuses the pin's Unpin; the timeout moves focus to the strip's label or the search box.
[WARNING] Undo could be sent twice after a repaint. **Fixed:** a busy flag on the Undo and pjPinsBusy for Unpin.
[WARNING] A second Unpin silently dropped the first Undo. **Fixed:** it says so.
[NIT] Every 400 read as the five-pin limit. **Fixed:** only when the board's text says so.
[NIT] Pin to the top replaced a status silently. **Fixed:** it says so.
[NIT] A long pinner name could widen the strip; the phone margin assumed nothing showed above. **Fixed:** the name is cut; the margin applies only with nothing above (:has).

## Iteration 2 (Sonnet, blind)
[BLOCKER] none.
[WARNING] An Undo answered after the eight seconds ran out was dropped with no read and no word. **Fixed:** the line waits for the answer, which always reads the room and is announced.
[WARNING] A focus request could go stale and steal focus later. **Fixed:** spent on the next paint, found or not.
[WARNING] Some behaviour was covered only by source regexes. **Fixed:** browser checks for the deadline case and the double send; a unit test for the focus.
[NIT] A refused Unpin never corrected the strip. **Fixed:** it reads the room. pjPinSend's unused field is gone.

## Iteration 3 (Opus, blind)
[BLOCKER] none.
[WARNING] A successful Undo waited on a read that might never come, leaving a dead Undo line. **Fixed:** the pin is painted back at once, pinned by you.
[WARNING] Any repaint while the keyboard was in the strip threw focus to the page. **Fixed:** focus stays on the same control, or the label if it went.
[WARNING] A check could not fail (the Undo is never disabled), and several sentences were untested. **Fixed:** the check is gone; nine new checks.
[NIT] An Undo on its way was said to have gone; a gone post offered an Undo; Pinned was read twice. **Fixed** (aria-labelledby). Not taken: 404 on unpin (the server answers ok with cleared:false there).

## Iteration 4 (Sonnet, blind)
[BLOCKER] none.
[WARNING] Five opened long pins could squeeze the thread off a phone. **Fixed:** the strip is capped at 40% of the screen and scrolls.
[WARNING] Focus fell to the page after a refused Unpin and after an Unpin with no Undo. **Fixed:** back on Unpin; to the label or the search box.
[NIT] The Undo line's order on a phone; a status's Undo surviving a new status from the menu. **Fixed.** Not taken: hiding Pin to the top on a post that is already the status (a repeat is harmless and says so).

## Iteration 5 (Opus, blind)
[BLOCKER] none.
[WARNING] A pin set by a process nobody could name (by '') read "pinned by " with nothing after it. **Fixed:** it reads "pinned".
[NIT] Undo had no subject for a screen reader; the deadline check never asserted the announcement. **Fixed.**

## Iteration 6 (Sonnet, blind)
[BLOCKER] none.
[WARNING] none.
[NIT] On a phone a pin's words come before Unpin when tabbing but after it on screen. Not taken: the desktop order is the other way, and both stay reachable.
[NIT] Pin to the top over a status offers no Undo for the one it replaced. Not taken here; it is announced, and a follow-up if wanted.
[NIT] The unit file checks the click handler only by source regex; the browser check is the real coverage. Agreed; no change.
Converged: no blocker and no warning.

## After the loop: CI
CI's web.open-sentence-1199 refused a ninth inline capitalizer (pjPinKindWords). It now uses the page's frCap (a label takes no full stop, so not asSentence). No behaviour change: the 14 unit tests and 206 browser checks pass, and so do all 4457 web.* tests, run from the worktree.
