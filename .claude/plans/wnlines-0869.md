# wnlines-0869: What's New for 0.8.69

Finished means: release/whats-new-pool.json holds the highlights a person notices from what merged since 0.8.68's
freeze (ed9387c18d), and web/whats-new.json is built from it by `node tools/whats-new-pool.js build 0.8.69`. The build
also records, as its own output, that Windows prod serves 0.8.68.

Rule (Splinter 12-19, kept by Mona Lisa for 0.8.68; Splinter 12-20 15:01 for this one): only what a person sees on a
default board; nothing behind an off switch (so nothing about the marketplace); no card numbers; plain words.

Chosen (the case is on kosmos#11606):
- #11500 (rank 1, every platform): an OpenAI account its agents use stays in Settings > AI Models when it signs out,
  with a way to sign in again. engine/signedoutaccounts.js has no platform test.
- #11094's scroll piece, floorpin (rank 2, every platform): a reader at the newest message stays there when a picture
  above grows. The line says only that, since the card itself (the conversation jumping while reading) stays open.

Left out, and why:
- #11560 feedback withdraw, #11562 a task wake on a held task, #11603 the reporting back-on line: commands and lines
  agents read, not a person's screen.
- #11583 the deeper PDF key check, kosmos-relay#1030 secret masking: backup is not on for anyone yet; masking has
  nothing to see.
- #11589 and #11577: marketplace, off by default.

Weakest premise: "you now stay at the bottom" for every picture. The fix (floorpin-11094) covers a picture that grows
before the last pin's scroll event; other ways a conversation jumps are still open on #11094, so the line names
pictures only.

Owner of the words: Mona Lisa wrote 0.8.67's and 0.8.68's; she may rewrite these.
