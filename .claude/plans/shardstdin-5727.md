# kosmos#5727: the node-shard check no longer hangs waiting for the end of its input

## What happened
`#9526: every test file is in exactly one node shard` (tools.shell-shard-4317.test.js) turned main red on 2026-12-14 (run
49201814026, job "suite (node 1/3)", a Mac): "node-shard.js 1 3 did not finish within 60s and was stopped". #10705 had
put the 60 s limit on it and left the hang itself unexplained.

## Cause, measured on Mortals 2026-12-16 (node 26.8.1, no suite running, load about 8)
The test hands node-shard.js its list (about 100 KB) with spawnSync's `input`, which on a Mac is a socket. Four calls,
taken in turn for 15 minutes, one child at a time, each stopped after 6 s:

| the child | its input | runs | hung |
|---|---|---|---|
| node-shard.js | 100,783 bytes through `input` | 5443 | 7 |
| a probe that logs each read | the same, through `input` | 5443 | 7 |
| node-shard.js | the same bytes, as a file | 5443 | 0 |
| the probe | 2 bytes through `input` | 5443 | 0 |

In all 7 hung probes the child had read every byte (65536, then 100783) and was waiting in the next read: the end of
the input never came. Before that, a first loop hung 4 times in 766 and other stretches not at all, so it comes in bursts.

## The change (one file, test only)
- `spawnBounded` writes a caller's `input` to a temp file and gives the child that file as its stdin. It is in the helper,
  not at the one call, so a later caller gets it too. tools.node-platform-10135.test.js already does this (#10173).
- The #10705 test also checks that a child given `input` has a regular file on fd 0 and reads all of it. With the new
  branch switched off it fails ("false 200000", wanted "true 200000").
- `tools/node-shard.js` is unchanged: run-tests.sh pipes the list to it from the shell, not through spawnSync.

## Weakest premise
Why the end is lost (node, libuv or macOS) is not known. The red on main was the same call with the same sign (no
answer within its limit) on another Mac; that it was this cause is inferred, not read from that run.

## Not done
- Other test files also use spawnSync's `input` (44 on one rough count). Most pass a few lines, and 2 bytes never hung
  here. Sizes between 2 bytes and 100 KB were not measured.
- One shared helper for this file and tools.node-platform-10135.test.js.
