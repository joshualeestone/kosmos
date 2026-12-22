# wnpoolwin-0871: record the Windows 0.8.70 prod promote in the What's New pool

## Why
The 0.8.71 cut (freeze 00:30 CST 12-22, pin 13cdfaee99) stopped at release.sh step 1b-ii at 00:35:
"Windows prod serves 0.8.70 but the pool records Windows prod 0.8.69" (kosmos#8924). #11657
(wnpool-0871) recorded the Mac 0.8.70 promote before the Windows 0.8.70 build was signed and
promoted, so lastProdWin was never moved. Nothing was claimed, bumped or built by the stopped cut.

## What
Run the documented step, `node tools/whats-new-pool.js build 0.8.71`, and commit its two output
files unedited:
- release/whats-new-pool.json: lastProdWin 0.8.69 -> 0.8.70; the two notes that shipped in 0.8.70
  get `shipped.windows: "0.8.70"`.
- web/whats-new.json: the 0.8.71 window drops "New agent opens on ready-made teams" and keeps
  "Kosmos+ teams say why". This is a second, separate defect: #11657 marked that item shown in
  0.8.70 (Mac prod) but did not rebuild web/whats-new.json, so main's window had disagreed with
  its own pool since 16:50 12-21. No check caught it; follow-up card.

The tool printed: "Windows prod serves 0.8.70: 0 Windows-only highlight(s) marked shown there,
and the pool now records it; 2 note(s) stamped as shipped in 0.8.70 on Windows".

No code changes. No hand edits.

## Checks
- `node tools/whats-new-pool.js prod-check` exits 0 on this branch; the cut's own step 1b-ii
  refused on origin/main 13cdfaee99 (the red arm).
- `node tools/whats-new-check.js 0.8.71` passes (1 highlight, mac 1, windows 1).
- yarn test:pre-pr.

## Merge
Under the 0.8.71 merge hold, alone, via `fleet-merge-hold.sh --except kosmos <PR>` (kosmos#8881),
Splinter's go 00:36 12-22. The cut is then re-launched pinned at this merge; nothing else enters
the pin.

## Weakest premise
That Windows prod serves 0.8.70 in fact. The tool read the Windows pointer itself to write
lastProdWin, and Splinter read the same that afternoon; if it were wrong, `build` would have
refused (it refuses a pointer it cannot read exactly).
