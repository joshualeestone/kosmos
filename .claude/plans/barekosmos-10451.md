# kosmos#10451: teach the bare `kosmos` where the agent's own shell runs the same file

**Card:** kosmos#10451 (item 2 split to kosmos#10454). **Branch:** barekosmos-10451. **Owner:** Baron Draxum.

## Problem

The instructions Kosmos writes for each agent spell every kosmos command with the CLI's full path. On a computer
whose permission rule allows only the bare `kosmos`, each such call is refused once. The card asks for the bare word
where the agent's PATH resolves to the same binary, the full path otherwise, with a test for both arms.

## What decides the spelling (engine/clipath.js, kosmosCliShownFor)

Per agent, never machine-wide: an agent's PATH comes from its launchd job file, and measured on this Mac 13 agents'
job PATHs hold ~/.local/bin and 3 do not (two Codex, one Homebrew runner). The bare word only when ALL hold:

1. a Mac; the installed CLI, the very file this code would name;
2. every kosmos on the agent's job-file PATH, and in the two tmux folders the supervisor may put first, is that file;
3. an interactive zsh login shell started with that PATH (Claude Code reads .zshrc; only zsh is trusted) finds the same
   file by real path, with no alias, function, other file, or empty or relative entry on its resulting PATH;
4. that answer is no older than KEEP_MS unconfirmed, and was given under the current profile files (size and time).

Anything else keeps the full path, which is the old behaviour. Unnamed callers (birth) keep the full path.

The shell runs in the background: bounded (5 s), its own process group, killed with any child, 200 ms grace after it
exits, backoff 1/5/30 minutes after a failure, refresh 6 hours, answers kept in cli-bare-10451.json (securewrite).
A test run never starts a real shell.

## Writing it into agents' files

- Toward the bare word: projects section, colleagues block and the typed room line respell quietly (no stale mark, no
  re-read owed): projects.spellingOnly, rulesChangedIn's two spellings.
- Back to the full path: only projects.respellEveryone does it, for agents whose blocks still teach the bare word where
  it is no longer safe (exact detection: blockRules lines, and the colleagues body line by line). It owes a re-read of
  'projects' and of a new 'colleagues' section (engine/instructionreread.js). server.js runs it on a withdrawal
  (clipath.onBareWithdrawn, fired by a lookup flip or by any call that returns the path after the bare word), at
  start, and every 10 minutes. The ordinary writers (tellAgent, you, policy) never take a block that teaches the bare
  word to an agent for whom it is unsafe.

## Rejected

- One machine-wide answer (wrong for some agent either way, measured).
- Asking bash (skips .bashrc, where an alias would go unseen).
- Reading Claude Code's shell snapshot instead of running the profile (per Claude session, not per job PATH, and not
  for Codex agents).

## Weakest premise

That an interactive zsh login shell with the job PATH sees what the agent's tool shell sees. A profile hook that
changes PATH only in a certain folder or terminal, or a file the profile sources on its own, is not seen until the
6-hour refresh; the folders the answer named are walked again on every call, which catches a new kosmos there.

## Tests

engine/clipath-bare-10451.test.js (38): both arms, alias, function, relative entry, tmux folder, not yet answered,
kept answer and its control, answers file, live job PATH, real stand-in shells (answering, hung, setsid daemon, bash
refused), backoff, keep window, profile edit, withdrawal notices, respellEveryone (both blocks, projects only, drift
left alone), the three writers both ways, server wiring. 49 mutants run across the rounds, each red (one equivalent
mutant's dead line removed).
