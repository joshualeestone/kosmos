# marketon-11111: the marketplace is on by default

Card: kosmos#11111. Splinter's call (2026-12-14 16:21): with no setting saved, the marketplace reads ON in 0.8.62; the off switch stays. **Merge gate (Splinter, 16:22):** build now, but merge only after Josh has seen it on in his own Kosmos and says yes, because the switch's comment reads like a condition he set ("off until he has seen it on his own Kosmos").

## Changes
1. `engine/marketplaceswitch.js`: with no file, the setting reads `{ on: true, ok: true }`. A saved `{ on: false }` (written by `kosmos marketplace off`) still reads off.
   - A file that cannot be read stays `{ on: false, ok: false }`, as before. Decided: the person may have written that file, and an unreadable setting should not turn on what they may have turned off. The CLI already says "Kosmos cannot read the marketplace setting, so it is off. Run kosmos marketplace on or off".
2. `server.marketplace-setting-10403.test.js`: no file reads ON, a saved off stays off, and a saved on reads on.
3. `install/kosmos`: the comment above `cmd_marketplace` names the new default.
4. Browser checks that open New Agent and expect the Team step from "Create a Team of Agents" must set the switch off themselves, rather than inherit the default. Which ones break is measured, not guessed. Measured under the new default: newagent-paths-4556 (150), teamsort-5021 and marketplace-10403 pass unchanged. orgchart-file-4559 and orgchart-import-1280 passed too, at first only because they open the page at `?tab=create`, a start-up path that did not read the setting then. They answer the setting as off at the browser, and since main's kosmos#11113 that start-up path reads it, so the stub is what keeps them on the plain Team step (both pass on top of #11113). The stub is the page's only: their sandbox board still lists workflow teams, which neither check reads. teamcreate-4557 timed out on the Team step's select. It runs its own board in a sandbox, so it now saves the switch off in that sandbox's data root before the board loads: both the page's answer and the board's team list then read off (a page-only stub would have left the board listing workflow teams). It passes again.
5. What's New for 0.8.62: one line, in that release's notes (not here).

6. **The same switch decides what the catalogue offers** (`engine/catalogue.js` `marketplaceOn()`): while it is on, the board lists and makes the workflow teams and the modules, in the Team step as well as the marketplace. So default ON means every board that never set it behaves as one that ran `kosmos marketplace on` today: that is the intended meaning, and what Josh's yes covers. `kosmos marketplace off` gives back exactly what an older board lists.
7. Tests that pinned the old default: `engine/marketplaceswitch.test.js` (no file reads ON) and `engine/catalogue.workflowteams-10403.test.js` (never set lists the workflow teams; OFF lists only "teams"). The 20 test files that mention the switch, workflow teams, modules or teamseed: 650 tests, 0 fail.
8. `web/index.html`: `MARKET_SEEN` starts at the server's default (true), so a first answer of on does not mark the team list stale and ask for it again. render-marketplace-10403 checks it on a fresh page whose first answer is slowed past the first list read; with the old starting value that check fails in Chromium and WebKit.
9. `kosmos marketplace` usage line says on is the default.

## Left out
- Opening New Agent from a `?tab=create` link did not read the setting, so "Create a Team of Agents" there opened the plain Team step even while the marketplace was on. Filed as kosmos#11113, and fixed on main before this branch was rebased: the link and a kept form read it now, and render-marketplace-10403 checks both.
- Until the board answers, the page treats the switch as off, so a click on "Create a Team of Agents" in that moment opens the Team step. It was so before; with on as the default it can reach anyone on a slow board. Left as it is: an unread setting stays on the safe side.
- Windows had no `kosmos marketplace` verb, so a Windows board could not turn the default off. kosmos#11131 added it on main before this branch was rebased; its usage line now says "on, the default" as the Mac's does, and its test compares the two word for word. The page still has no switch of its own.
- **Backups do not carry the switch** (`engine/backupboard.js`, pinned by its tests). A restored board starts at the default, on, so someone who turned it off turns it off again after a restore. Recorded on #11111; changing what a backup carries is the backup's own decision.
- The page's fallback when it cannot read the setting stays off (an old server, or a failed fetch). That is the safe side, and it only applies when the server does not answer.

## Weakest premise
That nobody depends on the default being off. Two unit tests and one browser check did, and are updated (items 4 and 7); anything else that did would be a test the 20-file run and the full suite did not cover.
