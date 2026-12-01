# #9448: the CLI's stdin readers pause, never destroy

Baron Draxum's inference from the CI trace (PR #9503's run, 2026-11-30 20:43) confirmed by measurement; see the card.

## Measured, hosted Mac (macOS 26.7.2), the real reader, stdin a file, stdout a fifo, stderr a socket, 3,000 runs at 8 and at 24 at once
- node 26.12.0: destroy 8 of 6,000 abort with the CI's assertion; pause only 0 of 6,000. After destroy, descriptor 0 is closed within 3 ticks.
- node 26.8.1: 0 of 6,000 either way; after destroy descriptor 0 is still open (so the earlier 8,000 runs, all 26.8.1, proved nothing here).
- Second run (2026-11-30 22:14): 24.19.0, the shipped node, 0 of 6,000 either way and descriptor 0 stays open, so installed users are not hit; 26.13.1
  destroy 7 of 6,000, the fixed reader 0; 26.12.0 destroy 6 of 6,000 again, fixed 0. Hosted Macs only, not Linux.

## Change
install/kosmos's two readers: pause and unref, no destroy. The first ends in process.exit on every path; the second can end without it,
and a paused pipe would keep it alive, so unref (a file stream has none, and needs none).

## Not changed
tools/windows/kosmos-cli.js (Windows has no such assertion in this path); the report hook and the bridges, whose stdin is a pipe, which libuv
does not close when it is 0 to 2 (read in its code, not measured).

## Review 1 (blind): nothing above MINOR
Fixed: the source pin no longer strips comments (the strip hid about 2,200 lines of a bash file) and catches other spellings of destroy; a late
data event after the end cannot re-arm the timer. Not here: the report bridges' destroy (its own card). Held: the shipped node's result.
