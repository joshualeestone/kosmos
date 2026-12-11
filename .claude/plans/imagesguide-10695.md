# #10695: agents can find out how to make or change a picture

**Finished looks like:** an agent with no image tool, asked to change the words on a picture, either returns an edited
picture without installing anything or says plainly which connection it needs.

**Measured first (on the card):** Codex 0.149.1 edits pictures out of the box. Grok and Antigravity carry image tools in
their apps (not run). Claude Code has none. Kosmos told agents nothing about any of this. So the gap is knowledge.

**Built:** `kosmos images --how` on both CLIs (engine/imagesguide.js), one sentence in the connections block of every
agent's instructions that says when to read it, and `kosmos images make` (engine/imagesrun.js), which makes or changes a
picture through the OpenAI account connected in Kosmos.

**Changed my mind, and why:** the first version was the guide alone, with a `codex exec` line to copy. Review found that
on a stock install an agent cannot run it: Kosmos's Codex is on no agent's PATH, and an account added in Kosmos is not in
~/.codex. My trials had passed only because this Mac has its own copy. Run by hand it also hung on an open stdin, and a
shell could change the person's words. The command settles all of it, on every system, and makes the guide shorter.

**Decided:**
- Nothing is sent without `--agreed`. Without it the command checks everything, names the company and account, and exits 4:
  a sent picture cannot be taken back.
- `--agreed` is the agent's word that the person said yes; nothing checks it. An agent can already send a file by other
  means, so this is a reminder at the right moment, not a lock. A yes given in Kosmos itself would be a lock: a later card
  if it is wanted.
- It says when the result came back smaller (a 4032 x 3024 photo came back at 1448 x 1086).
- A picture can carry instructions, so Codex gets its image tool and nothing that can act: the switches the org chart
  reader uses, bar the two the image tool needs, in a read-only sandbox. Codex's `apps` (the person's connected
  services) is on by default in 0.169.0, which is why the first version's two switches were not enough. Told to try
  everything, it could not read a planted file, write one or reach a web page. The picture is taken from where the image
  tool keeps it, and that copy is removed.
- Rejected: the org chart reader's hardened model list, which leaves the image tool alone in the list. It needs a file a
  new account may not have, and the probe found nothing the read-only run could do without it.
- The result never replaces a file. A HEIC is made a full-size JPEG first, on a Mac.
- It runs in the agent's process: no board route, so a stopped board does not stop it.
- The pointer had to fit under engine/create.brief-size-8735.test.js's ceiling (never raised), so the connections block
  lost "It is not repeated here because it rarely applies, and it is long."

- Everything that can be checked is checked before the person is asked: what the picture holds (not its name), the folder
  to save in, the account, the policy and Codex.
- The account is chosen for the agent (the default ChatGPT one first). No option picks another: add one if somebody asks.

**Weakest premise:** that an agent follows a guide it has to fetch. Another report like this one would change that.

**Measured:** Kosmos's own Codex 0.169.0, no `codex` on PATH, a ChatGPT sign-in, a HEIC made by `sips`, "Cafe" with its
accent and "$25" in the request: 25 seconds, right words.
**Not measured:** Windows and Linux; an OpenAI account on an API key; a phone's own HEIC; an agent inside a provider
sandbox that blocks the network or the temp folder.
