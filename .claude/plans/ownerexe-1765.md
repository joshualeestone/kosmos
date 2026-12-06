# ownerexe-1765: the owner check runs natively, not in Windows PowerShell (#1765 item 1)

**Posture:** production

## Finished looks like
1. On Windows, the delivery helper's owner check runs `bin\kosmos-pipe-owner.exe` (from `tools/windows/owner/KosmosPipeOwner.cs`), which does exactly what the PowerShell script did and prints the same two fields; the decision code is unchanged.
2. Measured on the Windows box on a real pipe: native 42 to 49 ms against PowerShell 237 to 275 ms, the same answer; so about 0.2 s off every delivery the board waits on.
3. Where the exe is missing (an older folder, a checkout that never built it), PowerShell runs as before. A native exe that is named but missing is a definite no in its own words.
4. The Windows build ships it with the same checks as `bin\kosmos.exe` (present, not older than its source, signed, accepted by Windows) and the zip check refuses a build without it. `verify-launcher.ps1 -Owner` proves the committed exe came from the committed source.

## Rejected
A long-lived checker process (its own lifecycle and stale-state cases) and an asynchronous say() (changes every delivery caller's contract).

## Weakest part
A third signed binary to keep in step with its source, and a rebuild on the Windows box whenever the source changes.

## Stated limits
Stacked on #10199 (saybudget-1765). #1765 item 3 (a second Windows account) stays open.
