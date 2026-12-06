# pwshpath-10184: a stock PowerShell runs `kosmos` from a person's Path

Card: kosmos#10184 (follow-up to #5358 / PR #10183). Stacked on branch winpath-5358.

## Finished looks like
A new Windows PowerShell under the default Restricted execution policy runs `kosmos` from the person's own Path,
and so does cmd.exe and a RemoteSigned PowerShell. Agents are unchanged.

## Measured state
- `<zip>\bin` holds kosmos.ps1, the extensionless Git Bash shim, kosmos-cli.js and kosmos.exe. PowerShell resolves
  `kosmos` to kosmos.ps1 first, so a Restricted policy refuses it (the #5358 probe arm pinned this).
- kosmos.exe (tools/windows/cli/KosmosCli.cs) finds kosmos-cli.js beside itself and the runtime at `..\runtime`.
- The updater moves `bin\` as one top-level entry, so a subfolder of it arrives with every update.
- tools/win-manifest-sign.js already reads `cp "$VAR" "$STAGE/..."` lines, so a second copy of the committed exe
  is checked against the commit like the first.

## Decision
- Ship the same kosmos.exe alone in `<zip>\bin\terminal\`.
- kosmos.exe: when its own folder is named `terminal`, use the folder above it (one source change, so the exe is
  rebuilt and re-signed on the Windows PC).
- Kosmos.exe puts `<root>\bin\terminal` on the person's Path. An install that recorded `<root>\bin` (#10183's
  shape) has it swapped on the next launch by the existing move logic.

## Rejected
- Changing the person's execution policy: a security setting that is theirs.
- Moving kosmos.ps1 out of `bin\`: agents' PowerShell and win32launch rely on it there.
- Putting kosmos.exe at the zip root: Kosmos.exe already lives there, the same name on a case-insensitive disk.

## Weakest premise
That PowerShell's command lookup, given a folder holding only kosmos.exe, runs it under Restricted. Execution policy
governs scripts, not executables, and the Windows test arm checks it on the runner, but it was reasoned before it
was run.

## Ship steps
- Homer rebuilds and signs BOTH tools/windows/cli/kosmos.exe (KosmosCli.cs changed) and tools/windows/Kosmos.exe
  (KosmosLauncher.cs changed) from this branch.
- Lands after #10183.

## Tests
- tools.win-installer-native.test.js: #10184 source test (Path entry, build lines, CLI fallback); the #5358 probe
  now expects Restricted and RemoteSigned PowerShell both to run kosmos, plus an arm that swaps an earlier `bin\`
  entry for `bin\terminal`.

## Review notes
- Iteration 2: kosmos.exe decides "use the folder above" by its own folder being named `terminal`, not by what
  files are present, so a damaged install names the missing kosmos-cli.js rather than a runtime path that never
  exists. The signer test now pins `bin/terminal/kosmos.exe` as a file it checks against the commit.
- Accepted, not fixed: AddBinToUserPath does not check that `bin\terminal` exists before swapping an older `bin\`
  entry for it. Kosmos.exe and `bin\` arrive in the same zip and the same update, and the build refuses a zip
  without `bin/terminal/kosmos.exe`, so a launcher newer than its `bin\` needs a hand-assembled folder. A guard
  would also make every probe arm stage the folder. Would change my mind: an update path that moves Kosmos.exe
  without `bin\`.
- Iteration 3: the probe again has a control that Restricted is in force (with `bin\` on the Path it refuses).
- Accepted: a `bin\` the person typed into their own Path stays first, so their PowerShell still picks kosmos.ps1
  (said in the README). A rollback to a build from before #5358 leaves the `bin\terminal` entry behind, harmless,
  the same leftover #5358 already had.
