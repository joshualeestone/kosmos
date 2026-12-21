# wnlines-0870: What's New for 0.8.70

Finished means: release/whats-new-pool.json holds the highlights a person notices since 0.8.69, and web/whats-new.json
is built from it by `node tools/whats-new-pool.js build 0.8.70` before the 14:00 freeze (Baron, Fleet Releases m17378).
The build also records, as its own output, that Windows prod serves 0.8.69 and stamps the picture line shipped there.

Rule (kept from 0.8.68 and 0.8.69): only what a person sees on a default board; no card numbers; plain words.

Chosen, words by Mona Lisa (m17383, 10:10 CST, from PigeonPete's drafts):
1. "New agent opens on ready-made teams" (rank 1, every platform): the marketplace is on by default since 0.8.69
   (#11117 merged after #11607's lines were written), so it shipped with no line. Mona checked it on the production
   0.8.69 download. "how its work flows" follows the team page's heading, "How the work flows". "New agent" is the
   button's own spelling.
2. "Kosmos+ teams say why" (rank 2, every platform): #11625 (#11618). Baron merges this branch only after #11625 is on
   main (asked in Fleet Releases). If #11625 misses the freeze, this item is taken out of the pool and the file rebuilt
   before 14:00.

Left out, and why:
- #11612 remind zone (a notesOnly item already), #11613 community answered mark, #11615 hold shown, #11614 whats-new
  command output: commands and lines agents read.
- #11210 then #11617: the marketplace switch in Settings was added and removed before any release shipped it.
- #11621 privacy box: a removal of explainer text; nothing new to point at.

Weakest premises:
- "Open one to see how its work flows": the flow section is drawn only when a member has focus lines, so a single
  agent or such a team has none. Told to Mona Lisa; her words stand unless she changes them.
- Line 1 is told as new to people who already have it since 0.8.69; the tool's own note says that is how a shipped but
  unannounced feature is told (Josh on #5711).
- Both lines go to Windows: the marketplace default and the Kosmos+ line are shared code (engine and web/index.html).
  That is reasoned from the code, not measured on a Windows install.
