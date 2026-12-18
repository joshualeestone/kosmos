# acctdrift-11388: say when an agent runs on another AI account than its launch file names (kosmos#11388)

Status: plan, 12-17. Claimed by Renet Tilley (rotation shard).

## Problem
#11382: after a reboot, agents came back on the wrong Claude account (a supervisor that started the tmux server gave
it its own CLAUDE_CONFIG_DIR). The cause is fixed there, but nothing compares an agent's live account with the one its
launch file names, so a server that picked up the wrong account (it keeps it until it ends), or any future cause,
is silent.

## What compares, and why these two values
- **Running:** the pane's Claude process environment, `ps eww` (loginexpiry.ccdFromPsEnv): the CLAUDE_CONFIG_DIR value,
  or null when unset. Already read for every Claude pane by the login notice (paneCcdReadWarm / paneCcdRead), so this
  asks tmux and ps nothing new.
- **Launched:** the launch file's own CLAUDE_CONFIG_DIR entry (plist on macOS, systemd unit on Linux): the value, or
  null when the file has no entry. NOT job.configDir: create.js records null for a default-account agent even when its
  launcher exports CLAUDE_CONFIG_DIR=~/.claude, and on macOS set-to-~/.claude and unset read DIFFERENT Keychain entries
  (the #2129 class). Raw entry against raw environment is the only pair that keys on what Claude Code keys on.
- Equal when both unset, or both set to the same folder after expanding a leading `~` and dropping a trailing `/`.
  Set against unset differs, even to ~/.claude (#2129).
- Skipped (never a line): a pane whose environment could not be read (undefined), a job file that cannot be read or
  has no job, a non-Claude agent, Windows (no pane environment; the login notice reads the job there, so the two
  would always agree).

## Plan (as built; review round 1 changed steps 2 and 3, see below)
1. engine/accountdrift.js (new): `launchCcdFromText(text, linux)` (the plist/unit parse, moved from
   setup-assistant.agentJobConfigDirs, which now calls it), `launchCcd(name, opts)` (`{ ccd }`, or null when there is
   no readable Claude job), `folderOf`, `sameAccount(a, b, home)`, `driftOf(read, launched, home)` and
   `groupDrifts(readings)`.
2. engine/status.js: `computeAccountDrifts(panes, nowMs)` looking at the reading the login notice keeps in the warm map
   (it never asks for one, so it adds no read and resets no cache; it keeps the last whole reading through a failed
   one, so a standing notice does not blink off for one bad ps). A fault in it returns no notice, never a failed
   snapshot. Judged only while the process that reading came
   from is alive and started before the reading was taken, and the launch file is read once per process and again each login TTL, so a file fixed by hand is seen (again when the pid
   changes; a failed read is tried again after a login TTL). A difference counts only when the process started after
   the launch file last changed (ps start time, to the second, against the file's change time; the shared second
   counts, since #11382's wrong-account restart follows the write at once; the start is read in the background, one
   ps for all, so the board never waits and nothing is said until it lands), so a move is not judged against the
   file of an earlier launch, even by a board that restarted in between. A launch value holding whitespace is not compared (ps cannot
   show it whole). Emails and names are kept a login TTL. Snapshot field
   `accountDrifts: [{ agents, names, running, launched, runningEmail, launchedEmail }]`, where running and launched
   are a folder's last part ('' for the home folder itself, null for the default account); no full path leaves the
   board.
3. web/index.html: one notice in its own slot beside the sign-in notice (not a line on the agent card: the sign-in
   notice is where a person already looks for an account problem, and one notice covers several agents on the same
   pair). Words (cut to the minimum after Josh's 12-17 simplification ruling): "<Name> is on a different AI account" /
   "Running on <account> instead of <account>." (several agents: "N agents are on a different AI account" / "<names>:
   running on ..."). "Instead of", not "started on": in #11382 the agent never ran on the account its file names. An account is its email, else "the account in <folder>", "the account in your home folder", or
   "the default account". Two folders signed in to the same email are not shown (one account to a person). No button,
   no option. A phone keeps the second line.
4. Tests: engine/accountdrift-11388.test.js (parse, compare, the pane-read parse, the snapshot field, a move, the
   caches, the page notice lifted from the page); render-login-expiry-3532 draws it at desktop and phone with an
   empty control.

## Decided: a default-account agent on the tmux server's account is shown (review round 3)
The supervisor's #3417 block gives a default-account Claude pane the tmux server's global CLAUDE_CONFIG_DIR when one is
set. That leak is #11382's cause (a second-account supervisor starting the server after a reboot), so comparing with
the launch file's own entry is what catches it, and the notice is shown. Rejected: treating the server global as the
default agent's "launched" account, which would silence the very case the card asks for. Weakest premise: a computer
where the board was deliberately started under an account, so every default-account agent runs there; the notice then
says something true (Kosmos started it as default, it runs elsewhere), but on every agent. Measured 12-17 on the fleet
computer: the server global is unset and all five Kosmos-made agents match their launch files, so it shows nothing.
What would change it: a report of that notice on a computer set up that way on purpose.

## Accepted limits (review round 8, deferred)

- Accounts are compared as written, after a leading ~ and a trailing slash: a symlinked folder, or one spelled in
  another letter case, reads as another folder. Two folders signed in to one email are still not shown, so this
  shows a line only when neither email can be read. No realpath: it would be a disk call per pane per poll for a
  setup Kosmos never writes (its launch files spell the folder one way).
- Groups are keyed on the values as written, so one pair spelled two ways is two notices with the same words. The
  same setup is needed; the cost is a repeated line, never a missed one.

## Round 9 (after the proof: Windows CI fix)

- Windows CI failed three of the new tests: on a Windows host path.resolve turned /Users/x into D:\Users\x. folderOf and the folder label now use path.posix, since these folders only come from a launchd or tmux environment (launchCcd answers null on win32). Checked with a stand-in that hands path.win32 to accountdrift.js and status.js: three reds on the old commit, 21 of 21 on the fix.
- The .claude.json read stays on path.join: the login notice shares that reader and passes Windows folders to it.
- Accepted: the notice shows only for agents the login notice reads, and a reading can be up to one login TTL old, plus the background start read. So after a wrong-account restart it can take up to about two login TTLs to appear. If the login notice ever stops reading some agents, the drift notice goes quiet for them. That errs toward silence, as the rest of the design does; the existing test "no entry created for an unread pane" pins the silent side.

## Not here (follow-ups on the card)
- Putting it back automatically: a restart may inherit the same server environment (#11382), so the line states the
  fact and does not promise a fix.
- The CLI `agent list` line and the iPhone card.

## Weakest premise
That the pane leader's environment is the agent's account. The login notice already relies on it (measured in
#7194 and #9486); a pane where the leader is a shell that started claude (recover-sessions) reads as unset and could
show a false line. Check: the login notice's read follows the same leader, so test what it does for that case first.

**Checked 12-17:** ccdFromPsEnv returns null (unset) for ANY text without the variable. So the pane read also records
whether it speaks for the agent's environment (`envSeen`): a HOME= entry (the supervisor always passes one;
rootFromPsEnv's rule; a shell started by login(1) shows none), and, after review round 1, a leader that is not a
shell (a shell that then ran `CLAUDE_CONFIG_DIR=x claude` shows its own environment, without x). Otherwise skipped:
silence, never a false line. Remaining gap: a non-shell wrapper (say `env` or a script runner) that sets the variable
for its child would read as the wrapper's environment; the supervisor launches claude directly, so none exists today
(measured 12-17: every one of the 21 tmux pane leaders on the fleet computer is `claude`).
