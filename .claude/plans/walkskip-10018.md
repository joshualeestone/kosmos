# walkskip-10018: the link walk reads node_modules folders at their top level (kosmos#10018, items 1 and 2)

Stacked on #9990 (roots-9942, head 62f2c32ad3). The PR opens after #9990 is on main.

## The problem

tools/print-roots.js walks a sandbox's sign-in places and folder settings for links out of the sandbox. It stops at depth 8 and at 20000 folders, and reports "cannot tell" past either. A runner install puts node_modules deeper than that, so every used sandbox read "cannot tell" for ever (#10018 item 1), and a large one hit the budget (item 2).

## The call

A folder named node_modules reached in the walk (not a start place, not at the depth limit) is read at its top level, and one level into @scope and .bin folders, so a link put there is still judged. A link from there that lands in the sandbox outside every node_modules folder (a workspace link, judged on the path below the sandbox's own folder) is followed in full. One that lands on a folder in another node_modules folder (the pnpm store) is not. Entries read count against the folder budget. A note counts the node_modules folders where a folder was left unread.

- **Rejected:** walking only known sign-in file names, which misses a link from a folder the board writes through. Also rejected: making the cut-short count a "could not be decided" row, since that is what made every used sandbox read cannot tell; the exit is 2 either way under the finder contract.
- **Weakest premise:** a credential kept deeper inside a node_modules folder (in .pnpm, a nested node_modules, or a package's own folder) is not checked. The note says so.
- **What would change it:** a real tool that keeps sign-ins inside node_modules.

Items 3 to 5 were fixed in #9990's follow-up loop. Item 6 stays a NIT.

## Review loop (blind, alternating Sonnet and Opus)

- **Round 1 (Sonnet):** 0 BLOCKER, 3 WARNING. Fixed: a link put straight into node_modules was missed (the top level is now read); a chosen folder named node_modules was cut short. Declined: the note as an unknown row.
- **Round 2 (Opus):** 0 BLOCKER, 2 WARNING. Fixed: @scope packages (one level in); workspace links are followed, the pnpm store is not.
- **Round 3 (Sonnet, whole branch):** 0 BLOCKER, 2 WARNING. Fixed: package paths judged only inside the sandbox's own folder; the note counts only folders left unread.
- **Round 4 (Opus, whole branch):** 0 BLOCKER, 2 WARNING. Fixed: .bin is read one level in; the note says which links were followed.
- **Round 5 (Sonnet, whole branch):** 0 BLOCKER, 3 WARNING. Fixed: package reads charged to the budget; the note names node_modules folders. Declined: .pnpm and nested node_modules (the documented cost).
- **Round 6 (Opus, whole branch):** 0 BLOCKER, 2 WARNING. Fixed: a link to a file is not counted. Declined then (reasoned as no observable change), taken in round 8: re-read by depth.
- **Round 7 (Sonnet, whole branch):** 0 BLOCKER, 2 WARNING. Fixed: a node_modules at the depth limit is cut like any folder. Declined: the note as an unknown row (as round 1).
- **Round 8 (Opus, whole branch, meant as the final read):** 1 BLOCKER, 1 WARNING. BLOCKER fixed, the reviewer's repro measured against both versions: a link followed at depth -1 returned through depthAt's -1 default before the depth cut, so a link out behind it read as nothing found. The default is now -Infinity. WARNING fixed: a node_modules folder is read again with more depth. Round 6's "no observable change" was wrong: the -1 default made the order matter.
- **Round 9 (Sonnet, whole branch, past the cap because round 8's BLOCKER was open):** 0 BLOCKER, 2 WARNING, 2 NIT. Declined, both err to the note and never to a silent miss: .BIN and @ spelled in other cases on Windows are counted, not read; a link landing under a chosen folder that sits below a node_modules path is counted, not followed. The loop stops here.

Every fix has a test arm, and a mutant reverting it turns that arm red (named in each commit).

**Got wrong and corrected:** in round 6 I declined the re-read-by-depth WARNING as "no observable change". Round 8 showed the order did matter through the -1 default.
