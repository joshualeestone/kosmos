# wnpool-0858: record the 0.8.57 prod promote; three highlights for 0.8.58

## Why
0.8.57 was promoted to prod (Mac and Linux) at 06:46 CST 12-11. The documented next step after a Mac prod
promote (docs/releasing.md, #5713) is `node tools/whats-new-pool.js build <next>`. 0.8.58 (Splinter 05:36:
#10777, #10785 and this record only) cuts right after; its step 1b-ii stops while prod is newer than the pool
records, and the build refuses a version with no highlight for mac and for windows.

## What
- Run `node tools/whats-new-pool.js build 0.8.58` on current main: lastProd 0.8.57, 0.8.57's four highlights
  marked shown and stamped shipped.
- Add three pending pool items (wording from Angel, PigeonPete and Mona Lisa, Fleet Releases 06:49 to 06:50):
  "Long file names keep their Allow and Deny" (#10777, mac), "A room post waits for an open question" (#10785,
  mac), "Agents hear when a file they changed is changed" (#10700, all platforms; shipped in 0.8.57, never
  announced). Windows is not tagged on the first two: a Windows agent has no screen Kosmos reads.
- Commit exactly the two files: `release/whats-new-pool.json`, `web/whats-new.json` (the tool's output).

## Checks
- the seven whats-new tool test files, `node tools/whats-new-check.js 0.8.58` (mac 3, windows 1), `yarn test:pre-pr`.
- Facts: #10700 on Windows checked by Mona and Angel against the 0.8.57 code (engine/filenotices.js,
  engine/kosmos-report-hook.js), not on a real Windows computer.

## Out of scope
Any code change. The window that shows What's New is unchanged.
