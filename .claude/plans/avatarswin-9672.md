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
The file gives the route its roster (status.setPaneSource and setPaneCapture: nobody borrowing a name) for every test,
as its own gate and read-once tests already did, instead of reading it through the tmux stand-in. The two tests that
set other rosters put this one back. Review 1 rejected my first version, which skipped the three on Windows: the
injection keeps the 304/etag and removed-agent arms running there, and the code they test runs there.

## Tests
- The file on macOS: 14 of 14, none skipped.
- With the tmux stand-in pointed at a file that does not exist (what Windows sees): 14 of 14.
- CONTROL: main's file with the same missing stand-in: 11 pass, 3 fail, the same three as the Windows run.

## Weakest premise
That the missing roster is the only Windows difference. The control above reproduces exactly the three Windows failures
on this Mac, so the next unselected-files run is the confirmation.
