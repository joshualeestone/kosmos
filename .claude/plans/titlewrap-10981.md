# titlewrap-10981: a long unbroken task title wraps in the task page's heading

Card: kosmos#10981 (found while building #10972), claimed by pigeonpete.

## Problem

A task title holding one long unbroken run (a pasted address) overflowed the task page's heading (#tk-title, an h2 in
.pjtitle) and scrolled the whole page sideways: 332 px past the window at 1400 wide, 1342 px at 390 (Chromium).

## Change

- web/index.html: `overflow-wrap: anywhere` on `.pjtitle h2`. It reaches #tk-title (the fix), #pj-one-name (whose own
  nowrap and ellipsis rule on a computer, and existing anywhere on a phone, leave it unchanged) and the static
  Documents heading (fixed text).
- docs/browser-checks/render-titlewrap-10981.js (gated): W1 the long title wraps (three lines or more), no overflow of
  its own, no sideways scroll; W2 CONTROL the project name keeps its rule (really cut by its ellipsis on a computer,
  wrapped on a phone); W3 CONTROL an ordinary title keeps one line; W4 no page errors. Light 1400 and dark 390.

## Not done here (on the card)

- The task heading's fixed 20 px line spacing under 22 px text, now visible on a multi-line address (#3438 fixed the
  same for the project name). It predates this branch.
- Comment wording and layout coverage nits from review round 4.
