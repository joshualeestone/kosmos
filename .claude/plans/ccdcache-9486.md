# ccdcache-9486 (kosmos#9486 slice 13)

## Measured first (12-05, this Mac's 0.8.47 board, board.log [loop-held] since its 02:16:47Z start)
engine/sessionccd.js (`sessionccd.js:48 < :139 < :144` and `< :120`) held the loop 34.9 s over the night, the largest
blocking caller left outside the minute sweeps. It runs two execFileSync tmux calls inside attachPluginReach, on every
GET /api/status and every project overview.

## In this branch
- engine/sessionccd.js: the reading is one generator (dirsSteps); sessionClaudeDirs drives it synchronously (API
  unchanged), sessionClaudeDirsAsync drives it with execFile, same outcome shape, never rejects.
- server.js sessionDirsCached: attachPluginReach's default. Per-session answers merged name by name, each with its own
  read time; a name unread or 30 s old is read again off the board's thread, one read at a time; a fresh unknown is
  kept undated (read again next call); a name not read for 120 s is forgotten. Unread is null = unknown, renders nothing.

## Call
A kept answer refreshed off the thread, rather than a synchronous read per poll.
Rejected: holding an old folder over a fresh unknown (it would claim the default folder for a session that may have
inherited a leaked server value, the unsafe direction).

## Weakest premise
That a session's Claude folder changes only when it restarts. A restarted session under another folder keeps its old
answer up to 30 s (the notice may say the wrong thing for that long).

## Tests
engine/sessionccd-6095 (+3: async = sync shape by shape, a throwing runner, real tmux), server.sessiondirs-cache-9486
(7, new). Controls listed in the proof.
