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

## Plan
1. engine/accountdrift.js (new): `launchCcdFromText(text, linux)` (the plist/unit parse, moved from
   setup-assistant.agentJobConfigDirs, which then calls it), `launchCcd(name, platform)` ({ ok, ccd } or null),
   `sameAccount(a, b)` and `driftOf(name, running, launched)`, `groupDrifts(readings)` like clientupdate.groupUpdates.
2. engine/status.js: `computeAccountDrifts(panes, nowMs)` reusing the login notice's per-pane reads; snapshot field
   `accountDrifts: [{ running, launched, agents }]`. Job file reads cached per name for the login TTL.
3. web/index.html: the agent card shows one line when its sessionName is in accountDrifts: "On another AI account
   than it was started with: running on <folder>, its launch file names <folder>." Folder shown by its last part
   (".claude-account-b"), "the default account" for unset; never the home path.
4. Tests: accountdrift unit (parse both formats, XML escapes, set/unset/same/different, ~ and trailing slash,
   skips); status compute with seams; the card line (page test + browser check).

## Not here (follow-ups on the card)
- Putting it back automatically: a restart may inherit the same server environment (#11382), so the line states the
  fact and does not promise a fix.
- The CLI `agent list` line and the iPhone card.

## Weakest premise
That the pane leader's environment is the agent's account. The login notice already relies on it (measured in
#7194 and #9486); a pane where the leader is a shell that started claude (recover-sessions) reads as unset and could
show a false line. Check: the login notice's read follows the same leader, so test what it does for that case first.

**Checked 12-17:** ccdFromPsEnv returns null (unset) for ANY text without the variable, including a shell whose
environment macOS hides. So the pane read also records whether it saw an environment at all (a HOME= entry, the
supervisor always passes one; rootFromPsEnv's rule), and a drift is judged only on a read that saw one. Otherwise
skipped: silence, never a false line.
