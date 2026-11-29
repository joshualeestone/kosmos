# Plan: onetmux (kosmos#9431)

Goal (Splinter 15:52): create, restart and remove cannot disagree about which tmux they use.

1. Measure where they agree and differ (done: they agree before a runtime switch; after the version-wall switch remove uses the switched tmux and create bakes the launcher's pick, #2955).
2. Decide: no single resolver (it would send a kill through the tmux the board switched away from). Pin both halves with a test instead. Done.
3. engine/agenttmux-9431.test.js, mutation measured (unifying remove onto create's resolver reds). Done.
4. Blind review 1 (0 BLOCKER; wording narrowed), full validation, proof, PR, merge, close #9431.
