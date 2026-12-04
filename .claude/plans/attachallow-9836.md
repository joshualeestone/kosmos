# kosmos#9836: an agent can see its daily attachment allowance before a send

**Done means:** `kosmos attachments` (both CLIs) prints what an agent has attached in the last 24 hours, what is left of
200 MB, and when more frees; a refusal says how much is left, when this file would fit, and a way to hand the file over
that the person can actually open from where they read Kosmos (or says plainly that where it is, they cannot).

**Built:**
- `engine/replyfile.js`: `allowanceOf(key)` reads the existing ledger (used, left, each entry's free time) and
  it replaces `sentToday` (its test callers read `allowance(name).used`), so the command and the refusal count the same way. `fitsAt` is when a file of a
  given size would fit. `allowanceText` is the words both CLIs print. The refusal in `attach` uses them, and asks
  `projects.resolveListedFile` (the download route's own rules) whether the file is one the person can download from
  the Files list or the project's page.
- `server.js`: `GET /api/attachments/allowance` (AGENT_TOKEN_ROUTES, world-checked). The caller is the agent its own
  header token names (`agentTokenCaller`, as `GET /api/tasks/mine`), so an agent reads only its own allowance; no name
  is read from the request. Refused for a remote session and another site.
- `install/kosmos` `cmd_attachments`, `tools/windows/kosmos-cli.js` `verbAttachments`, help lines.

**Rejected:** a "replaces an earlier file" mark (the card's optional item 3): it changes the stored message shape and
the page; left for a separate card, and the words now say every edition counts in full. Raising the 200 MB brake:
not asked. Changing every agent's instructions block: help and the refusal both name the command.

**Weakest premise:** clock words use this computer's local time; a person reading on a phone in another zone sees the
board's zone. The agent is on this computer, and it is the agent who reads them.

**Known gap:** the listed check applies the list's rules, not its length: a page shows the newest files first up to a cap, so an old file in a crowded folder can pass and still sit past the end of the page.
