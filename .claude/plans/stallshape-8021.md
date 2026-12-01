# stallshape-8021: the stall test's fixture is a verdict the board really returns (kosmos#8021, the last item)

**Done means:** the card's done-when, "either way the fixture matches the real verdict". Its other half, a full box said as a stall, shipped as fullboxstall-8021 (PR #8025, 11-05): the stuck-input sweep notes a pass `{ could_not, inputHeld, swept }` (server.js noteHeld), and passes past the threshold are a stall.

**The defect:** `engine/stallended-7212.test.js` built its streaks from `{ state: 'could_not', inputHeld: true }`. No code returns that. The delivery verdict for a full box also carries `busy: true` (chat.js), which `note()` skips, and the sweep's pass carries `swept: true`. So the test counted failures through a path no real verdict takes.

**The change (test only):** the fixture is chat.js's refusal while a menu is up, as returned, which `note()` counts. Two new tests: one shows that the busy input-held verdict adds nothing to a streak while the swept pass adds a pass and no try, with a control that the fixture is counted; one pins those three shapes in chat.js and server.js, so the fixture cannot drift back to a shape nothing returns.

**Measured:** the file 15/15; 3 mutants red (note() counting busy; swept counted as a try; chat.js's verdict losing busy).

**Weakest premise:** the shape pins are source matches, so a verdict built another way with the same fields would not be seen by them. The behaviour tests are what carry the claim.
