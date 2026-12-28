# filefix-11958: a --file refused as outside your folders says which folder to copy it into (kosmos#11958)

## Decided
The folder limit is a privacy guard: an agent hands its person only its own files, or a project's it is on. It stays. Only the message changes, as the card allows.

## Change
- engine/replyfile.js: at attach()'s one refusal for a file outside every allowed folder (`!where`), a `fix` field beside the unchanged `because: NOT_YOURS` (about 25 Windows tests compare `because` to NOT_YOURS exactly). `fix` is the same on every platform and names only the agent's own Files folder: `To attach it, copy it into your Files folder first (<Files>), then attach the copy.`
- No copy command: a suggested one can write through a link at the destination (into ~/.ssh, say), copies a file onto itself in some cases, and its text differs by platform, so a server test expecting the Mac form would fail on the Windows CI (of these tests, server.reply-file-6726 is the one the Windows shards select).
- No `fix` for an empty file, one over the size cap (round 4), or one over what is left of today's allowance (round 5): the copy would be refused too.
- No `fix` when the agent's own Files folder is a link, is not there, or cannot be read as a plain folder (`filesRoot`).
- No `fix` for a sensitive path (`sensitiveForFix`), so the refusal never points an agent at copying out keys, settings or Kosmos's own files. A failure to judge counts as sensitive. Sensitive means:
  - a dot name anywhere on the path as given or on the real path (round 5: a .git, a .password-store, a backup volume's .ssh; a `.env` that links to a plain file included);
  - a Library folder where macOS keeps one other than the person's own: the computer's (/Library) or another person's (Users/<name>/Library); a folder a person named Library elsewhere keeps the fix (round 6). And the computer's top-level System, ProgramData or Windows folder, by name (round 5);
  - on Windows, any AppData folder, another person's included, except the person's own AppData\Local\Temp (round 6);
  - in ~/Library outside iCloud Drive and cloud folders (`libraryOpen`);
  - on Windows, anything under %USERPROFILE%\AppData, which holds app data as ~/Library does and has no dot (round 3), except AppData\Local\Temp, where %TEMP% is, as /tmp keeps the fix on a Mac (round 4: the Windows CI's temp folder is there too);
  - a file in ANY project folder, whoever is on it: it is refused only because the agent is not on that project, or a nested one it is not on holds it, so a copy would carry it past that guard (round 4). Judged by spelling only, on the path as given and the real path, so advice costs no I/O and a refusal never resolves another agent's folder, a dead mount or a share (round 5, keeping #7232 B3). Spellings compare case-blind and in one Unicode form, with macOS's /private dropped (round 6). A project at or above home, the data root or the workers root is passed over: it gives nothing (WIDE_PROJECT), so it guards nothing, and counting it would take the fix away for every file (round 6);
  - anything `keptRoots` keeps (the Kosmos data folder and the legacy one, ~/.config, ~/.ssh, the workers root and what Kosmos writes in a connected agent's folder).
- Two exceptions among the kept places. A file in a subfolder of the agent's OWN Files gets the fix (round 5). A file directly in another agent's Files folder gets it on a reply to the person only (a colleague's file is the card's own case); on a room post, task message or check it gets none, since the copy would reach the room (round 5). There is no wider exception for the sender's own folder: a connected agent's folder can be something like ~/work and would cover other agents' folders.
- server.js: the four callers of attach() (reply, room post, task message, check report) append the fix as the last sentence of their error.
- install/kosmos and the Windows CLI print the server's error, so they need no change.

## Rejected
- Accepting any readable file and copying it in: it would remove the privacy guard.
- Suggesting a `mkdir -p` and `cp` command: see above.

## Known gaps
- A project folder spelled through a link elsewhere (other than macOS's /private) is not seen by the spelling match, so a file in it can still get the `fix` (round 5's trade for no I/O). Case-blind matching errs toward no fix on a case-sensitive volume.
- Untested on this Mac: the System, ProgramData and Windows names (they cannot be made here), and the allowance check (no test fills 200 MB). Both are read in review only.
- server.post-file-9242, server.task-message-file-11297 and server.check-file-10697 expect the `fix` but run on Windows only in the nightly job, not on a PR, so a Windows-only change to the Temp exception shows there first.
- A connected agent's loose file in its own folder, outside Files, Inbox and the briefs, still gets the `fix`: keptRoots keeps only what Kosmos writes there (round 4 noted it).
- A file in %TEMP% on Windows gets the `fix`, though another app's temp file can be private; the same holds for /tmp on a Mac.
- A created agent's file in its own folder, outside Files, gets the refusal with no `fix`, because the whole folder is a kept place.
- An agent whose Files folder has not been made yet gets no `fix`.
- On Windows a file on another drive is refused earlier, by the path-spelling check, with no fix.
- No attach() test runs with platform 'win32' (round 3 W2): it cannot run on this Mac. The AppData rule is tested on the helper alone, with win set.
- The Files rename-aside test arm may meet EPERM on Windows (round 3 N2); deferred, not seen.
- The Mac CLI reads `because` with a sed that stops at a `"` or a backslash, so a path holding one is cut short in the shown text. This was already true of every refusal.
