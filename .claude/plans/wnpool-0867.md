# wnpool-0867: What's New for 0.8.67

Finished means: release/whats-new-pool.json holds the highlights a person notices from what merged since the 0.8.66 pin
(5cffba6776), and web/whats-new.json is built from it by `tools/whats-new-pool.js build 0.8.67`, merged before the
0.8.67 freeze (Sat 12-19 07:00 CST). Stacked on wnpool-0866-promoted (the 0.8.66 promote record).

Chosen (Josh 12-17, absolute simplification: short, only what a person notices):
- #11191 (PR #11476) a team's project shows its work live, Messages / Work (rank 1; shown for any project with a team, not only marketplace teams: paintTeamLive reads p.team)
- #11467 nothing in the app is picked up and dragged by accident (all platforms, rank 2)

Left out, and why:
- #11188 a marketplace team keeps its look: the marketplace is off by default (marketplace-setting), so nobody sees it.
- #11198 join a company with one button: dark while company seats are off.
- #11466 nothing shown under a held message: it takes words away; there is nothing new to see.
- #11146 and #11189: iPhone app only, not in the desktop release.

To refresh tonight: anything merged after this draft (watch #11490, #11480 reaction above the composer).
