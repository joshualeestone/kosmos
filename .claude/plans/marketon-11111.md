# marketon-11111: the marketplace is on by default

Card: kosmos#11111. Splinter's call (2026-12-14 16:21): with no setting saved, the marketplace reads ON in 0.8.62; the off switch stays. **Merge gate (Splinter, 16:22):** build now, but merge only after Josh has seen it on in his own Kosmos and says yes, because the switch's comment reads like a condition he set ("off until he has seen it on his own Kosmos").

## Changes
1. `engine/marketplaceswitch.js`: with no file, the setting reads `{ on: true, ok: true }`. A saved `{ on: false }` (written by `kosmos marketplace off`) still reads off.
   - A file that cannot be read stays `{ on: false, ok: false }`, as before. Decided: the person may have written that file, and an unreadable setting should not turn on what they may have turned off. The CLI already says "Kosmos cannot read the marketplace setting, so it is off. Run kosmos marketplace on or off".
2. `server.marketplace-setting-10403.test.js`: no file reads ON, a saved off stays off, and a saved on reads on.
3. `install/kosmos`: the comment above `cmd_marketplace` names the new default.
4. Browser checks that open New Agent and expect the Team step from "Create a Team of Agents" must set the switch off themselves, rather than inherit the default. Which ones break is measured, not guessed. Measured under the new default: newagent-paths-4556 (150), teamsort-5021, marketplace-10403, orgchart-file-4559 and orgchart-import-1280 pass unchanged. teamcreate-4557 timed out on the Team step's select, so it now answers the setting as off with one page.route, like mobile-shots.js answers it as on; it passes again.
5. What's New for 0.8.62: one line, in that release's notes (not here).

## Left out
- The page's fallback when it cannot read the setting stays off (an old server, or a failed fetch). That is the safe side, and it only applies when the server does not answer.

## Weakest premise
That nobody depends on the default being off. Measured by running the Team-step browser checks against the new default.
