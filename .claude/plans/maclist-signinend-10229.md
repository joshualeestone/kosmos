# maclist-signinend-10229: main is red on the Mac-only list guard

## Why
PR #10238 (#10229) merged at 19:16 CST 2026-12-06 and added engine/signinend-10229.test.js, whose Muse test skips
off a Mac (`process.platform !== 'darwin'`). tools.node-platform-10135.test.js ("every unlisted file that asks
whether it is on a Mac is named here") fails on main 828410e9 for that file, so every PR's suite (node linux 1/3) and
Windows shard 1 are red. Measured: the guard on origin/main 828410e9 is 9 pass, 1 fail, naming only this file.

## Change
tools/node-macos-only.txt lists the file. Rule from the list's own header: a file belongs there when it passes off a
Mac only by skipping work it does on a Mac; one of its 13 tests (Muse) does. Rejected: naming it in the guard's READ
map, which is for files that ask but run fully on ubuntu, and this one does not.

## Cost
On a pull request the whole file runs on the Mac share instead of ubuntu: 13 tests, the twelve tmux ones among them.

## Validation
tools.node-platform-10135 10 pass (was 9/1 on main); test-support.file-summary-reporter-10135 5 pass;
tools.shell-shard-4317 26 pass.
