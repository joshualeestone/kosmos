# filefix-11958: a --file refused as outside your folders says which folder, and how to copy it there (kosmos#11958)

## Decided
The folder limit is a privacy guard: an agent hands its person only its own files, or a project's it is on. It stays. Only the message changes, as the card allows.

## Change
- engine/replyfile.js: at attach()'s one refusal for a file outside every allowed folder (`!where`), a `fix` field beside the unchanged `because: NOT_YOURS` (about 25 Windows tests compare `because` to NOT_YOURS exactly). `fix` names the agent's own Files folder and gives the copy:
  - Mac and Linux: `mkdir -p '<Files>' && cp '<file>' '<Files>/' (it replaces a file of the same name there) and attach the copy, <Files>/<name>.` A path or folder that holds a single quote gets the folder only.
  - Windows: the folder only, `To attach it, copy it into your Files folder first (<Files>), then attach the copy.` No command: in Git Bash `copy "<file>" "<Files>\"` breaks (`\"` escapes the quote), `$()` and backticks in a legal file name run as code in bash and PowerShell, and `%VAR%` expands in cmd.
  - No `fix` when the Files folder cannot be read.
  - No `fix` for a sensitive path (`sensitiveForFix`), so the refusal never hands over a ready command for copying out keys, settings or Kosmos's own files. The given path and its real path are both judged, and a failure to judge counts as sensitive. Sensitive means: a dot segment under home or a dot file anywhere (`hiddenRefusal`); in ~/Library outside iCloud Drive and cloud folders (`libraryOpen`); or anything `keptRoots` keeps (the Kosmos data folder and the legacy one, ~/.config, ~/.ssh, the workers root and what Kosmos writes in a connected agent's folder).
  - Two kept places still get the fix: the sender's own folder, and a file directly in an agent's Files folder (a colleague's file is the card's own case, and copying it is the agent's deliberate act).
- server.js: the four callers of attach() (reply, room post, task message, check report) append the fix as the last sentence of their error.
- install/kosmos and the Windows CLI print the server's error, so they need no change.

## Rejected
- Accepting any readable file and copying it in: it would remove the privacy guard.
- `cp -n`: it skips a same-named file silently, and the agent would then attach the old one.

## Known gaps
- On Windows a file on another drive is refused earlier, by the path-spelling check, with no fix.
- The Mac CLI reads `because` with a sed that stops at a `"` or a backslash, so a path holding one is cut short in the shown text. This was already true of every refusal.
