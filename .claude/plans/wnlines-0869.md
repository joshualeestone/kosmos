# wnlines-0869: What's New for 0.8.69

Finished means: release/whats-new-pool.json holds the highlights a person notices from what merged since 0.8.68's
freeze (ed9387c18d, the commit 0.8.68's published manifest names), and web/whats-new.json is built from it by `node tools/whats-new-pool.js build 0.8.69`. The build
also records, as its own output, that Windows prod serves 0.8.68.

Rule (Splinter 12-19, kept by Mona Lisa for 0.8.68; Splinter 12-20 15:01 for this one): only what a person sees on a
default board; nothing behind an off switch (so nothing about the marketplace); no card numbers; plain words.

Chosen (the case is on kosmos#11606):
- #11500 (rank 1, tagged mac): an OpenAI account its agents use stays in Settings, AI Models when it signs out,
  with a way to sign in again.
- #11094's scroll piece, floorpin (rank 2, every platform): a reader at the newest message stays there when a picture
  above grows. The line says only that, since the card itself (the conversation jumping while reading) stays open.

Left out, and why:
- Phone-only (iPhone and Android) and CI or test-only commits: this window is the desktop app's.
- #11560 feedback withdraw, #11562 a task wake on a held task, #11603 the reporting back-on line: commands and lines
  agents read, not a person's screen.
- #11583 the deeper PDF key check, kosmos-relay#1030 secret masking: backup is not on for anyone yet; masking has
  nothing to see.
- #11589 and #11577: marketplace, off by default.

Weakest premises:
- The picture line names only the case floorpin-11094 is built around: a picture that grows before the previous
  pin's scroll event, so the line says "load one after another", not "at once". Its own plan measured other cases it also helps (an archive with pictures, the room's poll);
  the line does not claim those, which is the safe side. Other ways a conversation jumps stay open on #11094.
- The OpenAI row is drawn only for a named account folder (one Kosmos made when the account was added), never the
  default ~/.codex folder, and only while an agent still names it, so the line says "you added in Kosmos that
  your agents use".
- The OpenAI line is tagged mac, as 0.8.68's Tasks line was (review round 2). The row is drawn for a named account
  folder an agent uses that holds no auth.json; that a Windows sign-out leaves the folder in that state was not
  measured here, so a Windows person is told nothing, which is the safe side.

Words: Mona Lisa's (12-20 15:04) for the OpenAI line, narrowed after review rounds 3 and 4, then in Mona Lisa's shape with the agents-use condition kept (round 7); the picture line narrowed after review rounds 1 and 4.

Owner of the words: Mona Lisa wrote 0.8.67's and 0.8.68's; she may rewrite these.
