# kosmos#10779: know within the hour when a new Claude Code draws a screen Kosmos no longer reads

The plan, its lead-time table and its weakest point are on the card. This file says what this first version holds.

- `tools/claude-redraw.js`: every 15 minutes, what is out (npm `next` and `latest`, the installer's `latest`); for a new
  version, download, checksum, run, judge, keep the drawings, say what must be said.
- `tools/lib/claude-redraw-standin.js`: the model's place, on this computer, so no account and no tokens.
- `tools/lib/claude-redraw-screens.js`: seven screens at 80 and 44 columns, our own words that prove each one is up, and what
  the real readers must say. Four of the seven are also answered, with the key a button would send.
- Not in it: web fetch (its tool is not offered at once), edit, plan approval, the model-switch menu, usage limit, signed
  out; the one real run on an account; the hourly job's call of `--check-alive` (it lives outside this repo). No job is
  installed by this change.

## Proof
- With Kosmos as it was before #10763, 2.1.345 gives 14 of 14 not read. With Kosmos now, 14 of 14 read and all 8 presses right.
- 2.1.337 with Kosmos now: the same 14 read. One run takes about 70 seconds and no tokens; the download is about 320 MB.
