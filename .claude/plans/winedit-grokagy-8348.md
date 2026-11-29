# winedit-grokagy-8348: the Grok edit hook on Windows (kosmos#8348, Grok slice)

## Goal
A Grok agent's file edits on Windows record their writer and keep an undo copy, as they do on a Mac (#5812 item 3).
Codex was done in #8367. Antigravity is a separate slice: Windows writes no agy hooks at all today (engine/win32agy.js),
so it needs the lifecycle hooks first and its own measurement.

## Changes
1. engine/groksettings.js: desiredContent writes the PreToolUse hook (matcher ^(search_replace|write)$) on win32 too,
   in commandFor's existing win32 form (`<node> <bridge>`, unquoted forward slashes, allowlisted paths), the form the
   lifecycle hooks already run there (#4010, measured under Git Bash, powershell.exe and cmd).
2. engine/win32keyed.js turnEnv (grok arm): ensurePrepared on <GROK_HOME>/hooks/kosmos-report-bridge.json. turnEnv runs
   once per supervisor start (win32codexsup startOnce; every turn reuses that env), not per turn (review 5), so a Windows grok agent born before this (create.js writes the file only at birth) gets the edit hook, and a
   wiped home gets its report hooks back (the #7976 residual the create.js comment names for Windows). Seam
   deps.grokBridge; default create.grokBridgePath(), null inside a test run.
3. Tests: grokkeep-5812 (the win32 form now carries the tool hook, same command as the lifecycle hooks),
   win32keyed.test.js (turnEnv writes, heals a wiped file, leaves an unchanged one alone, and a refused bridge leaves
   the file as it was and the turn's env built),
   new engine/grokhook.win32-8348.test.js (Windows CI only: the written command under cmd, powershell.exe, Git Bash and
   pwsh where present, with grok's PreToolUse payload on stdin, as far as the keep call on a stub board, with a
   read_file control that must produce no keep).

## Decided
- Write the tool hook on Windows before a real Windows grok payload is measured. Rejected: waiting for a signed-in
  Windows grok (needs-device). Why: if the payload differs, the bridge finds no file_path, sends nothing and prints
  nothing, and grok runs the edit (on the Mac build an empty answer and a timeout let the edit through), so the cost
  of a wrong payload is today's state. Weakest premises, both unmeasured on a Windows grok (review 3): (a) that it
  treats empty stdout and exit 0 as allow, as the Mac build does; the shells test proves exit 0 and empty stdout, not
  grok's reading of them; (b) what it does when the hook command itself fails (a missing bridge, a refused or stale
  node, a shell that will not start: a non-zero exit). If it reads that as a refusal, Grok edits on Windows would be
  blocked, not merely unrecorded. Mitigation: the heal rewrites the command at each supervisor start from the running
  node and the supportDir bridge, and the lifecycle hooks in the same file already run the same command on every turn
  (a failure there would already show as missing reports). The real-device check below includes (b).
- The default account's grok home is the person's own ~/.grok, so the heal's write lands there, as the birth write
  and the Mac supervisor's before-every-launch write (#7976) already do. Consequences, accepted as the Mac accepts them:
  a file the person deleted comes back at the next supervisor start, and the edit hook also runs for the person's own grok
  sessions in that home (the bridge posts to the default board port, as the lifecycle hooks in that file already do).
  Named here so nobody reads it as new.
- grokBridgePath was not exported from create.js (review 2): the default bridge threw, the catch returned null, and the
  heal was dead code that every injected test hid. Now exported, and a test reaches the production default
  (defaultGrokBridge with inTestRun false) and reds without the export.
- Heal at each supervisor start rather than only at birth (a file wiped while the agent runs stays gone until the
  next start, as on the Mac between launches). Rejected: a one-time migration at board start (a second call site, and it
  would miss a home wiped later).

## The one check that needs a real signed-in Windows grok
On Windows, a Grok agent (key or subscription) asked to edit a file in its folder: the card says "changed by <agent>"
and the undo copy exists. That proves the payload shape (tool_name, tool_input.file_path, cwd) on the Windows build.
Then the same agent with the hook command broken on purpose (rename the bridge in supportDir\bin for one turn): the
edit must still happen. That proves a failing hook does not block Grok's edits on Windows.

## Status
- [x] code and tests, local green, mutant (win32 exclusion restored) reds grokkeep; missing export reds win32keyed
- [x] challenge loop (in progress at this commit)
- [ ] full validation
- [ ] PR, Windows CI runs grokhook.win32-8348
