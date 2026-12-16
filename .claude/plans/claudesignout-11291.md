# kosmos#11291: removing the main Claude account must not say its sign-in was cleared

**Found:** 2026-12-16, preparing the #9733 Cloud walk. `clearDefaultIdentity()` drops only `oauthAccount` from
~/.claude.json. Claude's saved sign-in (.credentials.json, or the Mac's Keychain) stays. Five sentences said it was cleared.

**This PR is part 1, words only:**
- server.js: the Remove answer (two forms), the Delete answer, and the way back for a stopped agent.
- web/index.html: the Remove button's description.
Each says that Claude is not signed out, and the answers say how to do it: `claude auth logout` in a terminal.

**Not changed, and why:** removal still leaves the sign-in. #2684 chose that so that removing an account in Kosmos does
not sign the person out of Claude in their own terminal. A real sign-out, checked afterwards, is part 2 and stays on the card.

**Tests:** a made-up .credentials.json survives both removal routes unchanged, and neither answer says "cleared".

**Weakest premise:** that `claude` runs in the person's terminal under that name. The command is from Claude Code's own
help (`claude auth logout`). It was not run here: on the fleet Mac it could sign out working agents.

**Review 1:** "any saved sign-in", because there may be none; and the answers warn that the command also signs out agents
on the main folder.
**Review 2:** the answers name the computer ("on the computer running Kosmos"), since they are also read on a phone or a
second computer; the sign-out sentences come last; the failed-save answer has a test; four comments and one check label
no longer repeat the old claim.

**Limits:** the Keychain half is read from the code, not tested.
