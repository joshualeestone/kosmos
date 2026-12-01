# homeenv-9557: the #9549/#9557 controls clear AGENT_WORKFORCE_HOME too

**Why.** The 0.8.41 cut's suite (step 3, 12-01 13:40) was red on three controls: "the product (no sandbox)..." in
`engine/win32board.sandbox-9557.test.js` and `engine/win32job.sandbox-9549.test.js` (two). The release cut runs the suite
with `AGENT_WORKFORCE_HOME` set (its own cut home); #9557 made HOME alone a sandbox; the controls cleared only
`AGENT_WORKFORCE_DATA`. Reproduced: 3 red with the variable set, 0 without, on main.

**Change.** Both files take `AGENT_WORKFORCE_HOME` out in `beforeEach` and put it back in `afterEach`. Tests that need
HOME set it themselves inside the test, as before. No engine change.

**Rejected.** Clearing it in release.sh for step 3 (release.sh exports it at line 668): the cut gives the suite its own
home on purpose, and the suite should pass with it.

**Checked.** The two files and update-sandbox-9557: green with and without the variable. All `engine/win32*.test.js`
with it set: only these three were red before.

**Weakest premise.** That no other test in the suite has the same fault: the cut's own full run named exactly these three.
