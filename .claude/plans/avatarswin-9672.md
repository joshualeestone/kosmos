# avatarswin-9672: server.avatars-bundle-9672.test.js on Windows (kosmos#9689, from #9972)

## Goal
main's unselected-files Windows run 47572296469 (shard 8) is red on this file, both tries: three tests get no pictures
(`[]` for `['alpha','beta']`, a 304 for a changed picture, beta missing before its removal).

## Cause (read, not measured on Windows)
GET /api/avatars reads the running agents once (paneRoster) and refuses every key when that read fails, by design
(the gate test pins it). The test stands in for tmux with test-support/fake-tmux.sh, a shell script, which Windows
cannot run, so on Windows the roster is unreadable and the answer is empty. The three red tests are exactly the ones
that need a readable roster; the other eleven passed there.

## Change
The three are skipped on Windows with skipOnWin32 and a reason, as status.replied-since-9965.test.js does for its tmux
pane tests. No product change: on Windows the board has no tmux, and Kosmos never serves the board there today.

## Tests
The file on macOS: 14 of 14, none skipped. On Windows the next unselected-files run is the check.

## Weakest premise
That the empty roster is the only cause. If the next Windows run is still red on these three after the skip, it is
not, and the card reopens with that reading.
