# lastwriter-10700: tell the agent who last wrote a shared file when another agent changes it (kosmos#10700)

#7989 tells a file's owner, the first agent seen changing it, at its next turn. The agent who keeps the file now can be
somebody else: it took the file over, or the record is older than owners. That agent is told nothing.

**Change.** In `filewriters.noteWrite`, the previous record's agent (`last`), when it is neither the writer nor the owner, is
queued one notice in `engine/filenotices.js`, the queue the Claude Code hook already hands over on Mac and Windows.
Same rules as the owner's notice: still on the project, a session name, once per writer and last writer an hour.

**Decided:**
- No room note. The request was one quiet line, and the room already has the owner's.
- Its own book and cap (12 an hour per project), so it never takes one of the room's 6 places. Past the cap: silence.
  The agent's queue of 10 is shared with its owner notices: a busy hour can push the oldest out, counted, as before.
- It names the project (review 1): the queue is shared by all an agent's projects, and no room note places the file.
- Ownership does not move. #7989 rejected the last writer as the OWNER, and this keeps that.
- The shared header and the "not kept" line no longer say every notice is about a file you were first on, or that the
  room has every one.

Rejected: telling every past writer (noise), and one merged notice for both agents (two readers, two facts).

**Weakest premise:** that a once-an-hour line is quiet enough when two agents share a file all day: each hears of the other
once an hour. What would change my mind: a report that it is noise.

**Not covered**, as for the owner: an agent on a runner without the hook sees it only with `kosmos file-notices` (there is
no room note to fall back on), a notice not read within a day is gone, a write by a tool's own shell is not seen, and a file nobody wrote for 30 days has no
record.
