# #10695: agents can find out how to make or change a picture

**Finished looks like:** an agent with no image tool, asked to change the words on a picture, either returns an edited
picture without installing anything or says plainly which connection it needs.

**Measured first (on the card):** Codex 0.149.1 edits pictures out of the box. Grok and Antigravity carry image tools in
their apps (not run). Claude Code has none. Kosmos told agents nothing about any of this. So the gap is knowledge.

**Built:** `kosmos images --how` on both CLIs, printing engine/imagesguide.js (requires nothing), and one sentence in the
connections block of every agent's instructions that says when to read it.

**Decided:**
- The guide asks the person before a picture goes to another company: a sent picture cannot be taken back.
- It tells the agent to check the size: a 4032 x 3024 photo came back at 1448 x 1086.
- Bare `kosmos images` prints the guide too. There is nothing else for it to show.

**Rejected:** a `kosmos image edit` command that runs the provider. It needs consent screens, limits and billing words
per provider; the guide may be enough. Another report like this one after it ships would change that.

**Weakest premise:** that an agent follows a guide it has to fetch.

**Not measured:** the PowerShell form of the Codex command; a phone's own HEIC (the one tested was made by `sips`).
