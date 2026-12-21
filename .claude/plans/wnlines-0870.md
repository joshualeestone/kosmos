# wnlines-0870: What's New for 0.8.70

Finished means: release/whats-new-pool.json holds the highlights a person notices since 0.8.69, and web/whats-new.json
is built from it by `node tools/whats-new-pool.js build 0.8.70` before the 14:00 freeze (Baron, Fleet Releases m17378).
The build also records, as its own output, that Windows prod serves 0.8.69 and stamps the picture line shipped there.

Rule (kept from 0.8.68 and 0.8.69): only what a person sees on a default board; no card numbers; plain words.

Chosen, words by Mona Lisa (m17383, 10:10 CST, from PigeonPete's drafts):
1. "New agent opens on ready-made teams" (rank 1, every platform): the marketplace is on by default since 0.8.69
   (#11117 merged after #11607's lines were written), so it shipped with no line. Mona checked it on the production
   0.8.69 download. "New agent" is the button's own spelling. "Open one to see what it does" (Mona Lisa m17387,
   10:13) replaced "how its work flows", which a single agent or a team without a flow section would not show.
2. "Kosmos+ teams say why" (rank 2, every platform): #11625 (#11618). Review round 3: the line is shown only on a
   computer without Kosmos+, and for single agents too, so the line says both (PigeonPete's rewording, in Mona Lisa's
   words, m17389). Baron merges this branch only after #11625 is on
   main (asked in Fleet Releases). If #11625 misses the freeze, this item is taken out of the pool and the file rebuilt
   before 14:00.

Left out, and why:
- #11612 remind zone (a notesOnly item already) and #11615 hold shown: commands and lines agents read. (#11613 and
  #11614 merged before 0.8.69's cut, so they belong to 0.8.69, which left them out for the same reason.)
- #11210 then #11617: the marketplace switch in Settings was added and removed before any release shipped it.
- #11621 privacy box (open at the time of writing): a removal of explainer text; nothing new to point at.

Weakest premises:
- Line 1 is told as new to people who already have it since 0.8.69; the tool's own note says that is how a shipped but
  unannounced feature is told (Josh on #5711).
- Both lines go to Windows: the marketplace default and the Kosmos+ line are shared code (engine and web/index.html).
  That is reasoned from the code, not measured on a Windows install.


## 12:45 CST: line 2 held for 0.8.71

#11625 missed the freeze: its 183-check Linux browser run went red on render-plus-signin-3478 at 12:30, and a fixed
head needs a fresh run of about 70 minutes, past 14:00. Baron moved #11625 to 0.8.71 (fleetreleases m17475). So the
"Kosmos+ teams say why" item is set to status held, since 0.8.71, and web/whats-new.json rebuilt with only line 1
(mac 1, windows 1). Held rather than deleted, so Mona Lisa's words ship with #11625: when it merges, set the item back
to pending. since 0.8.71 is a note for that person; the build chooses by status, not since.
