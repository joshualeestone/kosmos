# phoneconfirm-11386: the iPhone says when a hold was last confirmed today, with the time

**Finished looks like:** a held task on the iPhone says "Last confirmed today at 9:41 AM.", as the board and the CLI do once #11384 lands, and a wait with no reason given
says it too.

**The call:** the time is in the phone's own format (the same formatter the page's other hold times use). With no reason, the line follows the
wait, and only while that wait is still to come, which is #11384's rule on the board.

**Rides along:** #11365 (two iPhone UI tests wait for the Remove button's new label instead of reading it once), so the hosted iPhone jobs run once for both.

**Order:** after #11384, so the three places agree. If this lands first, the phone is right and the board catches up.

**Weakest premise:** #11365 was parsed, never run here; the hosted iPhone run is its test.

**Shown:** the task page's logic tests pass, 1370 of 1370, and fail on main's code.
