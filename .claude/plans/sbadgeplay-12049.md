# sbadgeplay-12049: Google Play badge beside the App Store badge, permanent close (#12049 part 2)

Part 1 (#12050, the centred X as an inline svg in a grid cell) merged and was reverted by #12067 after
render-reactpin-11480 failed in CI's Linux WebKit. That failure turned out to be run order, not the badge: the check's
WebKit arm fails whenever it is the first WebKit check in a job (Ice Cream Kitty, #12074, run 53057009346). This branch
is rebuilt on main after the revert and carries the X too.

## Finished looks like
On a desktop board the bottom-left corner shows Apple's App Store badge and Google's official
Play badge, 10 px apart, with one X for the pair. A close hides both for good on this computer.
Inside My Agents (an agent's page) the pair stacks and stays within the 268 px column. In an open
project room, and on an agent's page with no My Agents column, the badges do not show (review 1
and 3: the pair reaches the composer there, and stacked it covers content that cannot scroll clear).

## Change
- web/index.html: second link (a.sbadge-play) with web/icons/google-play-badge.png, drawn as the
  Kosmos+ pane draws it (60 px, -10 px margin: Google's PNG carries 41 of 250 px transparent
  margin, about 9.8 px at 60 px), its img takes no pointer so the gaps stay the page's.
  SBADGE_KEY becomes kosmos.storeBadges.closedAt and is permanent (SBADGE_BACK_MS and
  sbadgeClosedRecently removed, sbadgeClosed added). PLAY_STORE moves above sbadgeInit.
  body.has-myagents stacks the pair; My Agents list padding 72 -> 122 px. Two :has hides, each its
  own rule: an open project room (#pj-one-view) and #panel-detail without has-myagents.
- The X: the &times; glyph gives way to two 12 by 2 px spans (.sbadge-xbar) turned 45 degrees about the circle's centre,
  not #12050's svg in a grid cell. The render check asserts the bars' box is centred within half a pixel, with a control
  that bars moved 3 px read off-centre.
- Unit test, render check and its README row updated.

## Decided
- New key, not the old one: a 30-day close of the App Store badge alone must not hide the
  Android badge (the card's own reason for doing both in one change).
- Stack on the agent's page rather than shrink: Apple's badge minimum is 40 px on screen.
- Order App Store then Play, in reading and Tab order alike.

## Weakest premise
That "beside" allows stacking on the one page where side by side does not fit. Josh sees the
pictures before the pool. This branch's reactpin result in CI depends on run order until #12074 is fixed, so a red
there says nothing about the badge.
