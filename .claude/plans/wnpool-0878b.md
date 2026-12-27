# wnpool-0878b: What's New for 0.8.78 (one highlight)

0.8.78 freezes at 07:00 CST 12-27 (Splinter agreed, 12-26). Mona Lisa's ruling (Fleet Releases m19087, 17:59 CST
12-26): one highlight, for Mac and Windows, icon chat, rank 1.

1. **Memory warnings come in time**: "Kosmos reads an agent's memory against the point where it actually fills, so the
   "memory is nearly full" notice reaches you before it does." From #11873 and #11874. The 0.8.68 notice measured
   against an assumed 1M limit while Claude Code compacts near 360K to 400K, so it had not fired since 12-03.

One change to her words: "Kosmos now reads" became "Kosmos reads", because the window allows 140 characters and hers
was 143 (`whats-new-pool.js build` refused it). The meaning is unchanged.

Left out (her reasons): #11865 and #2864 (nothing a person sees), #11877 (agents only), #8738 (off behind its switch),
#10470 (iPhone app, not this cut). The older pending CLI items stay in the pool.

Change: release/whats-new-pool.json gains the item; web/whats-new.json rebuilt with `node tools/whats-new-pool.js build 0.8.78`.
