# wnpool-0859: record the 0.8.58 prod promote; four highlights for 0.8.59

## Why
0.8.58 was promoted to prod (Mac and Linux) at 10:27 CST 12-11, and Windows prod serves 0.8.58 too. The
documented next step after a prod promote (docs/releasing.md, #5713) is `node tools/whats-new-pool.js build <next>`.
0.8.59 cuts after this record merges (Splinter 11:24: code freeze 13:30, then only this record, cut by 14:00).

## What
- Run `node tools/whats-new-pool.js build 0.8.59` on current main: lastProd 0.8.58, 0.8.58's three highlights
  marked shown and stamped shipped; Windows prod recorded at 0.8.58.
- Windows went 0.8.56 -> 0.8.57 -> 0.8.58 on 12-11, so the build stamps 0.8.57 notes as shipped on Windows in
  0.8.58 (its message says so). Set those three to "windows": "0.8.57" by hand.
- Add four pending items (Mona Lisa's draft, 08:41; line 1 out per Splinter 12:20, fallback in):
  "Answer Gemini and Grok by number" (#10810, mac), "The Issue tile says why" (#10753), "Missed runs show on the
  project" (#10165), "Your initial beside your messages" (#10778).
- Commit exactly the two files: `release/whats-new-pool.json`, `web/whats-new.json` (the tool's output).

## Checks
- the seven whats-new tool test files, `node tools/whats-new-check.js 0.8.59` (mac 4, windows 3), `yarn test:pre-pr`.
- #10165 is not on main when this is built: it waits behind #10719 (shared files) and merges before 13:30 either
  way. If it misses the freeze, its line comes out and this record is rebuilt.

## Out of scope
Any code change. The window that shows What's New is unchanged.
