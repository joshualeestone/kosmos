# kosmos#9965: an account move asks a session that has answered nothing for its handoff

## What happened (12-04, PigeonPete's own switch; measured from transcripts and the job's run log)
The new Kosmos job started at 12:30:33 with an empty session. At 12:30:55 the move asked that session for its handoff
(#9010). With nothing in context it rebuilt one from the daily note and git state; after the restart the next session was
pointed at it and acted on an older note, running git and a node test in a relay worktree with no message from anyone.

## What changes
- engine/status.js `paneSessionReadAsync(target)`: the conversation the pane's claude holds, from Claude Code's own
  record of its process, `<config>/sessions/<pid>.json` (pid: the pane's first process or a child of it; config: the
  process's CLAUDE_CONFIG_DIR from `ps eww`, or ~/.claude when unset and the environment is shown). The record counts
  only when it names that pid and this pane (`tmux` ends in the pane id). `{ root, sessionId }` or null.
- engine/status.js `conversationReplied(root, id, { procStartMs })`: false only when that conversation has no
  transcript under root's projects (none is written before the first message) and the process is under a week old;
  true for a real reply (a resumed conversation's old replies count); null otherwise, including a transcript with the
  person's first message and no reply yet.
- server.js `moveHandoffDeps().ask`: an IDLE Claude agent on a Mac or Linux pane whose conversation reads false is not
  asked: "its current conversation had not started yet, so it had nothing to hand over." Nothing is typed, nothing pointed at.

## Decisions
- Review 4 replaced the start-time reading (newest reply before the tmux start, under the process's folder, file not
  written since, no resume flag). Four rounds each found another way a session holds context that those markers could
  not see: a vendor folder, a resume by flag, a stale registry pick, a resume typed into a shell, an in-session /resume.
  The record names the conversation itself, so all of those read it directly.
- Measured 12-04 on 2.1.337, on a throwaway Haiku session in a private tmux: `/clear` changed the record's sessionId,
  `/resume` changed it back to the resumed conversation's id. All 21 live records on this Mac named an existing
  transcript except one session nobody had typed in, which read false.
- Only a measured false skips. Every "cannot be told" asks, as before.
- Not on Windows (no tmux pane; the supervisor resumes the same conversation). Not for other runners. Not a busy card.
- Rejected pointing the new session at the agent's last handoff: which file is "its" handoff is not known to the move.

## Weakest premise
That only `--fork-session` starts a new, empty-transcript conversation that already holds context. Measured 12-04:
`--fork-session` does (a new id, no file, the parent's context), `--continue` keeps the id and its file, `/clear`
gives a new empty id (correctly nothing to hand over), `/resume` restores the resumed id. An in-session way to fork,
if Claude Code has or adds one, would leave no flag and be skipped. The forked record is shaped exactly like a fresh
one, so nothing in it can tell them apart.

Second: that the record is current: Claude Code rewrites it on /clear and /resume (measured), and the reading takes it at the
moment of the ask. A record format change in a later Claude Code (a renamed field, another folder) reads null and asks,
so it fails toward asking. Second: a conversation whose first message is in flight with no row written yet reads false;
the idle gate covers it (a card with a request in hand is working, not idle).

## Tests
- engine/status.replied-since-9965.test.js (9): conversationReplied on absent, no reply, resumed, a reply past 1 MB,
  and the null shapes; rootFromPsEnv; paneSessionReadAsync against real processes (node, since macOS shows no
  environment for its own system programs) read by the real ps and pgrep with only tmux stubbed: the pane's process,
  a child of a shell, another pane, no record, another pid, a bad id, tmux failing.
- server.move-handoff-9010.test.js (6 for #9965): skipped with nothing typed and the right reads; asked when true,
  null or throwing; asked for an unreadable record or no pane; Windows and Codex asked; busy asked; default wiring.
- Live, read only: PigeonPete, Mikey and Leo read replied true; the untyped `josh` session read false; a missing pane
  read null.
- Review 5 guards: a record must be written by the process (startedAt within two minutes after ps lstart); no file is
  trusted only for a process under a week old; parsed rows must agree with the reply test; the card is read again.
  Mutants R12 to R17, all red.
- Mutants, all red (11): no pane match, no pid match, no child search, two files accepted, absent read null, any file
  read as no reply, no id check, a partial record skips, unknown skips, no pane check, no platform or idle check.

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
| 4 | Opus | BLOCKER: /recover-sessions runs claude --resume under a shell, so the pane's first process is zsh and the flag is unseen | FIXED by redesign: Claude Code's own per-process record, searched on the pane's process and its children |
| 4 | Opus | WARNING: an in-session /resume leaves no flag | FIXED: the record follows it (measured: /clear and /resume both rewrite its sessionId) |
| 4 | Opus | WARNING: the newer-file scan looked only in one folder spelling | FIXED: the conversation's id is searched in every projects folder |
| 4 | Opus | WARNING: no test of the pane read; a comment overstated the wiring test | FIXED: real-process tests with only tmux stubbed; comment rewritten |
| 4 | Opus | NIT: --from-pr, --teleport, a clock stepped back | FIXED: the record reading uses neither flags nor clocks |
| 4 | Opus | NIT: an unreachable branch in rootFromPsEnv; default folder from the server's home | NO CHANGE: the branch guards a future ccdFromPsEnv; the supervisor runs agents as the board's own user |
| 5 | Sonnet | WARNING: no transcript also happens when Claude Code's 30-day cleanup removed it | FIXED: "no file" reads false only for a process started within a week, else null |
| 5 | Sonnet | WARNING: the reply test reads JSON spelling; a drift reads every reply as none | FIXED: a no is believed only when the parsed rows agree; any real assistant row it missed reads null |
| 5 | Sonnet | WARNING: a stale record can match a reused pid | FIXED: the record's startedAt must be within two minutes after the process's own start (ps lstart; measured 1.5 s) |
| 5 | Sonnet | NIT: the sentence states more than was measured | FIXED by the above: it is said only after a parsed, young, matched reading |
| 5 | Sonnet | NIT: the idle card can go stale during the reads | FIXED: the card is read again before a skip. The wiring test then caught the default reader dropping the process start (fixed, mutant R17) |
| 6 | Opus | WARNING: a transcript holding only the person's first message read false, losing that unanswered instruction | FIXED: only NO transcript (young process) reads false; any file without a reply reads null and asks. The JSON cross-check is no longer needed and is gone |
| 6 | Opus | WARNING: a nested claude -p child could stand in for the pane's claude | FIXED: a pane process with a record decides alone (bad record: null); children only when it has none (a shell); kind must be interactive. Mutants R18 (after adding a misshapen-record arm: the first test only reached R21's branch), R20, R21 red |
| 6 | Opus | NIT: dead branch in rootFromPsEnv | FIXED: removed |
| 6 | Opus | NIT: the re-read used the same gathered capture | FIXED: safeRosterUnheld({ after: true }) |
| 6 | Opus | NIT: "had not answered anything yet" is false after a /clear | FIXED: "its current conversation had not started yet" |
| 6 | Opus | NIT: the child test waited a fixed 150 ms | FIXED: polls pgrep up to 5 s |
| 6 | Opus | NIT: compare procStart strings instead of Date.parse | NO CHANGE: every timezone, DST and locale failure was shown to fail toward asking (measured under five TZs) |
| 7 | Sonnet | WARNING: "no transcript" assumed the folder records transcripts at all | FIXED: some other conversation's transcript must be there, else null (R23 red) |
| 7 | Sonnet | WARNING: --fork-session and --continue unmeasured | MEASURED: --fork-session gives a new id with no file and the parent's context, so it is asked (command line read; R24, R25 red); --continue keeps the id and its file |
| 7 | Sonnet | WARNING: a half-written own record fell through to the children | FIXED: it decides, null (R22 red) |
| 7 | Sonnet | NIT: the test header described the old no-reply arm | FIXED. The file name is kept (renaming it is churn) |
| 7 | Sonnet | NIT: the production re-read path is untested | NO CHANGE: every failure there gives an empty roster, no card, and an ask |
| 7 | Sonnet | NIT: startedAt is read before a skip; a relative config path | NO CHANGE: harmless; a relative path finds no record and asks |
| 8 | Opus (final, whole branch, no plan) | WARNING: an in-session /branch could fork with no flag | MEASURED, no change: on 2.1.337 /branch writes the new conversation's transcript at once with the parent's replies, so it reads true and is asked |
| 8 | Opus | WARNING (low): "the folder keeps transcripts" is judged across the account | NO CHANGE: --no-session-persistence is print only (excluded by kind), and cleanupPeriodDays cannot be 0; narrowing to the record's cwd folder brings back the folder-spelling problem (#2406) |
| 8 | Opus | NIT: the pane reads spend the ask's time budget | NO CHANGE: bounded by the 5 s per-call limit and run only for idle Claude cards |
| 8 | Opus | NIT: the default folder is the board's ~/.claude | NO CHANGE: the supervisor runs agents as the board's own user; a mismatch finds no record and asks |
