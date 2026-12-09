# macinusewin-9827: server.macinuse-9827.test.js passes on Windows

Card: kosmos#9827 (the test it added), reported on kosmos#9689 (the scheduled Windows run of the files the Windows job
does not select: run 48036809143 on main, red in server.macinuse-9827.test.js).

## Finished looks like
The windows-rest run of this branch has server.macinuse-9827.test.js green, with every other file unchanged from main,
and the test still passes on macOS. A failure of the status-poll control says the board's own error, so any future
Windows red names its cause.

## Calls made
- The cause was the test, not the product: it sets test-support/fake-tmux.sh (a #!/bin/sh script) as tmux, which
  Windows cannot run, so the board answered 500 "we could not run tmux at all on this computer". Fixed the way every
  sibling board test does it: serveOnWindows() from test-support/faketmux-win (kosmos#8378), which serves those reads
  in process on Windows only and does nothing on macOS and Linux.
- The control's assertion now includes the response body, which is how the cause was found (run 48171375935).
- Rejected: skipping the test on Windows. The Mac app is macOS only, but the board code under test runs everywhere.

## Verified by
- windows-rest run 48173091111 on d6b80dc293: 1764 of 1764 files ran; the only red is tools.pool-wait-10368.test.js,
  red on main too (April's half of kosmos#9689). Control: main's run 48036809143 had server.macinuse-9827 red.
- macOS: 15 of 15 pass.
