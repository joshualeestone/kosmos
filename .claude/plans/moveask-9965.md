# kosmos#9965: an account move asks a session that has answered nothing for its handoff

## What happened (12-04, PigeonPete's own switch; measured from transcripts and the job's run log)
The new Kosmos job started at 12:30:33 with an empty session. At 12:30:55 the move asked that session for its handoff
(#9010). With nothing in context it rebuilt one from the daily note and git state; after the restart the next session was
pointed at it and acted on an older note, running git and a node test in a relay worktree with no message from anyone.

## What changes
- engine/status.js `repliedSinceStart(name, session, startMs, { root })`: true when the newest transcript's newest real
  reply (newestReplyAt) is at or after the session's start; false only when that reply is before it AND the file is
  under `root`'s projects folder (real paths, so a projects folder shared by link matches) AND the file has not been
  written since the start; null otherwise (no start, no root, no transcript, no readable reply, another folder, or a
  file written since the start). Claude Code writes no transcript before a session's first message, so a fresh
  session's newest transcript is the previous session's.
- engine/status.js `paneProcessReadAsync(target)`: the pane's own claude process (pane_pid is the claude process):
  `root`, the config folder it reads (its CLAUDE_CONFIG_DIR from `ps eww`, or ~/.claude when unset), and `cmd`, its
  command line.
- server.js `moveHandoffDeps().ask`: reads the session start first; an IDLE Claude agent on a Mac or Linux pane whose
  process is read, was not started with --resume / -r / --continue / -c, and reads false is not asked: "it had
  answered nothing since its session started, so it had nothing to hand over." Nothing is typed and nothing is
  pointed at.

## Decisions
- Only a measured false skips. Every "cannot be told" asks, as before.
- Not on Windows: the supervisor resumes the same conversation there. Not for other runners: their transcripts are
  not read here. Not a busy card: a session on its first turn has a request in hand.
- The folder the running PROCESS reads, not the job's: by the ask the move has already written the new account into
  the job, and a vendor account's `~/.kosmos-*` folder is not one configRoots scans, so its current transcripts are
  invisible and the old Claude file would be found in their place.
- The session's own transcript, not the self-report hook record (selfreport.turnTakenOf): that record loses a turn
  whose report never reached the board.
- Rejected pointing the new session at the agent's last handoff instead: which file is "its" handoff is not known to
  the move, and a stale one is the failure this card is about.

## Weakest premise
That a session holding context always leaves a mark this can see: a reply since the start, a write to its file since
the start, a resume flag on its process, or a folder other than the one found. A conversation switched inside Claude
Code (its /resume command) after the start, with no row written yet, would show none of them. The reading of the file's
write time is what covers it, and it is reasoned, not measured, that /resume writes to the file.

## Tests
- engine/status.replied-since-9965.test.js (9): fresh, answered, the same-second edge, a prompt with no answer, an API
  error row, no transcript or start, a vendor folder, a projects folder shared by link, a file written since the start.
- server.move-handoff-9010.test.js (6 new): skipped with nothing typed and the right arguments; asked when true, null or
  throwing; asked for resume and continue flags, an unreadable process; asked on Windows and for Codex; asked when busy;
  the default reader wired in the right argument order.
- Measured on this Mac: the process reader on PigeonPete's own pane read `.claude-account-b` and a claude command line,
  and a missing pane read nulls; the reader on its own session read true, and false with the start moved a day later.
- Mutants, all red: never skip, no platform, runner or idle check, unknown skips, strict boundary, no file or no reply
  reads false, resume flag ignored, unreadable process skips, root not passed, no folder check, no written-since check,
  a loose flag match.

## Review ledger
| round | model | finding | outcome |
|---|---|---|---|
| 1 | Sonnet | WARNING: a fresh session busy on its first turn (no reply row yet) could read false and be skipped | FIXED: only an idle card is skipped; test for working and needs_you; red when the idle check is removed |
| 1 | Sonnet | WARNING: "only just started" is false for a session idle for hours | FIXED: "it had answered nothing since its session started" |
| 1 | Sonnet | NIT: no `before` kept on the skip path | FIXED: comment (pickup is never called after asked:false) |
| 1 | Sonnet | NIT: handoffWords prints the why verbatim | NO CHANGE: reads correctly after the rewording |
| 2 | Opus | BLOCKER: a vendor account's folder is not scanned, so its old Claude transcript reads false and a working agent is skipped with a false sentence | FIXED: the file must be under the running process's own config folder (ps eww); a vendor folder reads null and is asked |
| 2 | Opus | WARNING: a session resumed by hand holds context with no new reply | FIXED: a resume or continue flag on the process asks; a file written since the start reads null |
| 2 | Opus | WARNING: the default wiring was never run | FIXED: a test with no reader handed in checks the argument order |
| 2 | Opus | NIT: the plan quoted the old sentence | FIXED |
| 2 | Opus | NIT: the plan's weakest premise named the wrong risk | FIXED: rewritten |
| 2 | Opus | NIT: a relocated CLAUDE_CONFIG_DIR has the same gap | FIXED by the process folder check |
| 3 | Sonnet | WARNING: ps text with no environment shown read as "unset", so the default ~/.claude folder | FIXED: rootFromPsEnv reads unset only when HOME= is shown, else null; red when that check is removed |
| 3 | Sonnet | WARNING: a stale registry entry names an old file while the session writes another | FIXED: any transcript beside it written since the start reads null; test plants a registry entry, red without the scan |
| 3 | Sonnet | NIT: pane_pid is claude only because the supervisor execs it directly | NO CHANGE: measured on this Mac (the reader read claude's own command line); a wrapper would only miss a resume flag |
| 3 | Sonnet | NIT: the resume pattern over-matches a bare -r or -c token | NO CHANGE: the safe direction (asks) |
| 3 | Sonnet | NIT: realpath of a missing projects folder throws | NO CHANGE: caught, null, asks |
| 3 | Sonnet | NIT: anything that touches an old transcript makes it ask | NO CHANGE: the safe direction |
| 3 | Sonnet | NIT: no planted-transcript test through server.js's pair | NO CHANGE: the default wiring test pins the call, and the reader is tested on planted files and measured live |
