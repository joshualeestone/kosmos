# serverenvread-12001: the serverenv test's pane writes its output whole

Card: kosmos#12001. Red on main: run 52738976843, engine/supervisor-serverenv-11382.test.js:93; the default-account pane
read back 'unset\nunset\n' where four 'unset' lines were expected. Not a leak (every line read is 'unset'): the helper
start() returns as soon as the file is non-empty, and the pane's printf can write it in pieces.

## Call
The pane writes "$1.tmp" and renames it to "$1"; the file appears only when whole. One change covers every start() caller.

## Rejected
- Waiting in the reader for four lines: couples the reader to the line count; a pane that truly wrote fewer would wait
  out the 5 s limit instead of failing on content.
- A longer sleep: a timing guess.

## Weakest premise
That the partial read is the only cause. A real leak reads as a value other than 'unset', never as a missing line, so
the rename cannot hide one.

## Tests
- The file: 4/4.
- Demonstration (not committed): the pane's write split in two with a 0.6 s pause. Written straight to "$1" (main's
  shape): 3 pass, 1 fail ("the agent's own pane lost an account variable"). Through temp and rename: 4/4.

## Review log
