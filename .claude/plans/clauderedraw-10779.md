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

## What keeps silence from looking like a pass
- `verdict`: a pass needs every screen at every width, up once, read, and pressed right. A bad screen must be bad twice.
- A message is written down with the result before it is sent, and sent again until it goes. `--check-alive` speaks when the
  job stopped, cannot look for over a day, or holds a message nobody got for over 3 hours; the same problem every 6 hours at
  most, however often it is asked.
- A run that fails, is cut off, or cannot keep its drawings counts as a try; after three it is said. Every version still out
  is run until it has a result of its own.
- The job judges with the readers of today's main, fetched and unpacked for each run, and its message names that commit. The
  checkout it runs from goes stale (119 commits behind when measured). A run by hand uses its own checkout's readers and
  remembers nothing, so an unmerged fix never counts as a pass.
- The message holds words and paths, never a drawing: a drawn prompt in the reader's window makes claude-msg take it for an
  open one and press no Enter. Measured with a real Claude Code window; old and new side by side are in the file it names.
- One run at a time. A cut-off run ends its tmux server and removes its folder; the next turn of the job sweeps what a hard
  kill left.
- A version that never works is tried every 15 minutes, then hourly, and after 8 tries every 12 hours and said once a day.
- A tag of another form (a prerelease) is said once and hides nothing. A reader that falls over a drawing counts as not read.
- The program must carry Anthropic's signature before it is run; the checksum only catches a damaged download.

## Proof
- With Kosmos as it was before #10763, 2.1.345 gives 14 of 14 not read. With Kosmos now, 14 of 14 read and all 8 presses right.
- 2.1.337 with Kosmos now: the same 14 read. One run takes about 70 seconds and no tokens; the download is about 320 MB.
