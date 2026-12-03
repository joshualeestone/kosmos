# wnpool-0843: record 0.8.42 in the What's New pool so the 0.8.43 cut can run

The 0.8.43 cut (pin 64b3bf1d35) stopped at release.sh step 1b-ii: `whats-new-pool.js prod-check` exit 3, "prod serves 0.8.42 but the pool records 0.8.41". Nothing was claimed, bumped or built.

0.8.42 shipped with NO What's New on either platform: its cut ran with KOSMOS_CUT_NO_WHATS_NEW=1 (launch 2026-12-02 00:19, pin abfb247c3d, re-cut at 40d8b114d5). So:
1. `node tools/whats-new-pool.js shown 0.8.42 --promoted --none` records Mac prod 0.8.42 with nothing marked shown (lastProd).
2. Windows prod 0.8.42 was built from the same 40d8b114d5, also with no What's New. The tool's own message names the hand route for that: set `lastProdWin` to 0.8.42 and retire that release's Windows-only lines by hand. There are none to retire, because none were shown.
3. `build 0.8.43` then leaves web/whats-new.json unchanged (the same four highlights wn-0843 chose), and `prod-check` exits 0.

Weakest premise: that Windows 0.8.42 showed no What's New. It was built from the same no-What's-New commit, so its file there named 0.8.41, a version the window does not show for 0.8.42. If that is wrong, the cost is one Windows-only line shown again.
