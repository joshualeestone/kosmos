# wnpool-0878b: What's New for 0.8.78 (one highlight)

0.8.78 freezes at 07:00 CST 12-27 (Splinter agreed, 12-26). Mona Lisa's ruling (Fleet Releases m19087, 17:59 CST
12-26): one highlight, for Mac and Windows, icon chat, rank 1.

1. **Memory warnings come in time** (line as changed below). From #11873 and #11874. The 0.8.68 notice measured
   against an assumed 1M limit while Claude Code compacts near 360K to 400K, so it had not fired since 12-03.

Changed from her words (review 1): her line said the notice now "reaches you before" memory fills. In the code
(engine/status.js ceilingFor, #11873 plan line 48) the real point is learned from a session's own first automatic
compaction, so a new session's first fill still gets no early notice. The line now says only what is true, and fits
the window's 140 characters (hers was 143): "After an agent's memory fills once in a session, Kosmos warns you with "memory
is nearly full" before it fills again."

Left out (her reasons): #11865 and #2864 (nothing a person sees), #11877 (agents only), #8738 (off behind its switch),
#10470 (iPhone app, not this cut). The older pending CLI items stay in the pool.

Change: release/whats-new-pool.json gains the item; web/whats-new.json rebuilt with `node tools/whats-new-pool.js build 0.8.78`.

Review 2: quotation marks dropped ("warns you it is nearly full"), because the room note says "85% full" rather than "nearly full", so the quoted words were not what every person sees. Final line: After an agent's memory fills once in a session, Kosmos warns you it is nearly full before it fills again.
