# winpath-5358: a terminal the person opens on Windows finds `kosmos` (kosmos#5358, Windows half)

## Finished looks like
A person who installed Kosmos on Windows opens a NEW cmd.exe (or a PowerShell that allows scripts) and
`kosmos --version` runs, without restarting or editing anything. Uninstall leaves their Path exactly as it was.

## Measured before building (main, 12-05)
- The agent's own shell already finds kosmos (win32launch.childEnv, engine/win32-kosmos-shell-5358.test.js).
- Nothing in tools/windows or engine writes the user's Path (grep for SetEnvironmentVariable, HKCU Environment, setx: none).
- bin\ holds kosmos.exe (cmd, CreateProcess callers), kosmos.ps1 (PowerShell picks it first), extensionless kosmos (Git Bash).

## Decision
In the launcher's every-launch registration (RefreshWindowsRegistration), after the Apps entry:
- add <root>\bin to HKCU\Environment Path once, appended, value read unexpanded and written back as its kind,
  never setx (1024-char cut), then broadcast WM_SETTINGCHANGE "Environment";
- remember the entry in the Apps entry (KosmosPathEntry) so a moved install swaps it and uninstall removes exactly it;
- skip, and say so under --console, when machine Path + user Path would pass 32,766 characters.
Uninstall removes the remembered entry (only that one) before removing the Apps entry.

Rejected: machine Path (admin, Kosmos is per user); a shim in an already-on-Path folder (not ours);
changing the person's PowerShell execution policy (a security setting that is theirs).

## Known limit (recorded by the Windows arm)
PowerShell resolves `kosmos` to kosmos.ps1. Under a stock Restricted policy it is refused; under RemoteSigned a file
extracted from a downloaded zip may carry Mark-of-the-Web and be refused too. cmd.exe works everywhere. Making the
person's PowerShell work under Restricted needs a bin folder without the .ps1 for people (a KosmosCli.cs change and a
re-signed kosmos.exe): a follow-up card, to be filed when this PR opens and named in its body.

## Weakest premise
That writing the user's Path without asking is acceptable. It is per user, reversible, and the uninstall undoes it.

## Ship steps
Kosmos.exe is committed and signed: the Windows PC rebuilds and signs it from this source before merge
(as signin-9979 did); the build refuses an exe older than KosmosLauncher.cs.

## Tests
tools.win-installer-native.test.js: source arm (any OS) and a Windows probe arm against HKCU\Software\KosmosTest,
with a control that the runner's real user Path is unchanged, and new-terminal cmd and PowerShell checks.

## Decided in review (iteration 3)
- Kosmos remembers an entry only when it added it; a bin\ the person typed in themselves is never taken off.
- A Path stored as something other than text holds nothing of Kosmos's, so the uninstall does not stop on it.
- Every launch re-adds the entry if the person took it off by hand while Kosmos is installed. Accepted: the
  command staying reachable is the point of the card, and the uninstall is the way to take Kosmos off a Path.
  Revisit if a person asks to keep Kosmos without the command on their Path.
- (iteration 5) During a move the record names the old entry and the new one until the Path is written, so a move
  stopped by a crash or a sign-out is finished by the next launch, and an uninstall in between takes both off.
- (iteration 7) Accepted limit: if something deletes the Apps entry (a registry cleaner, a hand edit), the record of
  Kosmos's Path entry goes with it, the next launch reads the entry as the person's, and an uninstall then leaves it.
  Kosmos cannot tell the two apart without a record. A Path entry that could not be added is reported only under
  --console, as the shortcut and the Apps entry already are; the PR body says so.
