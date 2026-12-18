# wnpool-0867: What's New for 0.8.67

Finished means: release/whats-new-pool.json holds the highlights a person notices from what merged since the 0.8.66 pin
(5cffba6776), and web/whats-new.json is built from it by `tools/whats-new-pool.js build 0.8.67`, merged before the
0.8.67 freeze (Sat 12-19 07:00 CST). Built after the 0.8.66 promote record (#11484, merged).

Chosen (Josh 12-17, absolute simplification: short, only what a person notices):
- #11191 (PR #11476) a team's project shows its work live, Messages / Work (rank 1; shown for any project with a team, not only marketplace teams: paintTeamLive reads p.team)
- #11467 nothing in the app is picked up and dragged by accident (all platforms, rank 2)
- #11480 (PR #11490) a reaction on the newest message stays above the composer (rank 3)
- #11433 (PR #11452) a Claude agent that answers again stops showing a sign-in problem (rank 4; the same kind of recovery 0.8.66 named for Grok and Gemini)

Left out, and why:
- #11188 a team keeps its look: a small look change (a team built in the Team step shows it too).
- #11198 join a company with one button: dark while company seats are off.
- #11466 nothing shown under a held message: it takes words away; there is nothing new to see.
- #11146, #11189 and #11340: iPhone or Android app only, not in the desktop release.
- #10648 (PR #10798) GIPHY's logo mark and credit in the GIF preview: terms, not a change a person goes looking for.
- #10858 board half (PR #11472): a held room post says nothing about the wait; it takes words away.
- PR #11454 masking long byte numbers: a safety detail, nothing to try.
- #11324 (PR #11425) first-run setup: seen only by a new install, never by someone updating.
- #11479, #11481, #11431: tools and tests.
- Later merges (to 23:18Z): #11489 file-store cleanup, #11450 account folder names, #11451 Claude Code cursor reading, #11141 tmux reads: correct behind the scenes, nothing to see; #11215 and #11236 Android; the rest tests and tools.

Final list read 2026-12-18 18:00 CST, merges through #11321 (23:34Z); #11321, #11222 and #11306 are Android, iPhone and a triage tool.
