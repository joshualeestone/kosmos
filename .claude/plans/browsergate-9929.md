# browsergate-9929: a promote gate that opens the staged build's board in a real browser

Card: kosmos#9929 (the page-renders half of #2036).

## Problem
Every promote gate talks HTTP: staging-experience-check.sh redeems the boot nonce with curl, plus-signin-auto.sh drives the sign-in with fetch. A build whose page loads but whose script dies on first paint (a syntax error in web/index.html, a module that 404s) passes every gate.

## Change
- `tools/lib/throwaway-board.sh`: the sandboxed throwaway board, moved unchanged out of plus-signin-auto.sh (download or copy, sha256 check, unpack, sandboxed boot, port ownership check, teardown). plus-signin-auto.sh now sources it; its 46 tests pass unchanged.
- `tools/board-render-check.js`: headless Chromium through the borrowed pinned Playwright (KOSMOS_PW_NODE_PATH, else ~/work/pw-runtime), launch defaults only. Four steps: fresh (no-cookie context, 2xx page), rendered (the page's own script hides #boot-cover, no page error, no console error, no failed same-origin request; ERR_ABORTED ignored), action (click #fr-next; the page itself fetches /api/accounts, 2xx; the first-run leaves pane 1), control (JavaScript off: #boot-cover still shows). Writes the record.
- `tools/lib/board-render-record.js`: record spec and check CLI, beside the sign-in record (same recordDir).
- `tools/board-render-auto.sh`: one command, pointer -> throwaway board -> check.
- `tools/board-render-verified.sh` + promote-channel.sh: after the sign-in gate. 0 pass; 1 refuse, not forceable; 2 warn, promote, one line in promote-render-unverified.log.

## Measured
- Real staging 0.8.46 (sha 8a3793ea): all four steps pass, gate exit 0.
- The same tarball with `const ((( ` added at the top of the main script: rendered fails ("Unexpected token '('"), action fails, control passes; gate exit 1.

## Decisions (and the weakest premise)
- Exit 2 warns rather than holds, like the sign-in record (#3940). Nothing runs board-render-auto.sh on its own yet, so a hold would stop every promote until someone did. Weakest premise: that Josh's #3940 ruling, made for the sign-in gate, fits this gate too. A hold is a one-line change if he wants it.
- The throwaway board is sandboxed, so it does not enforce the board token: the /api call here proves the page's script works, not the #2023 cookie path, which stays with staging-experience-check.sh.
- The action is coupled to the first-run's markup (#fr-next, #fr-pane-1). If first-run changes, the gate fails with a reason naming the selector; that is a gate to update, not a silent pass.

## Not changed
- Who runs board-render-auto.sh on a cut (a release step, like the sign-in run): a follow-up for the release runbook.
