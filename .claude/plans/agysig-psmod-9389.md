# agysig-psmod-9389: the Antigravity signature check gets no PSModulePath (kosmos#9389)

## Goal
On Windows, a board started from a PowerShell 7 window no longer refuses Google's genuine Antigravity download as
"not signed by Google".

## Measured first (windows-latest, never-merge branch agyprobe-8348-never-merge)
- Run 46267625963: installAntigravityWin32() refused agy 1.5.20 as unsigned; the same file matched the manifest's sha512.
- Run 46268443591: Windows PowerShell 5.1 under 7's PSModulePath fails Get-AuthenticodeSignature and Get-Acl (Security
  module) and Get-FileHash; ConvertTo-Json, Add-Type, Get-Item and Get-CimInstance work. With PSModulePath deleted all
  pass (the control).

## Change
engine/runners.js: authenticodeOf starts 5.1 with signatureEnv(process.env, file), which drops PSModulePath in any
spelling (win32env.envDelete), as win32launch does for agents (#5385). win32update's own check already imports the
module by full path.

## Scope decided
Only this call site: a sweep of engine/ for the cmdlets that break (Get-AuthenticodeSignature, Get-Acl, Set-Acl,
Get-FileHash, ExecutionPolicy, Cert:) found runners.js the one unprotected caller; taskguide.js names Get-FileHash in
prose for a person, and tools/ scripts are run by people and CI, not the board. Rejected: deleting PSModulePath from the
board's own process.env at start, which would cover every future caller but changes what every child inherits, for a
class with one live member.

## Test
engine/runners.agysig.win32-9389.test.js: a pure arm (any spelling dropped, the rest kept, the input untouched) and a
Windows arm that forces 7's module path, shows 5.1 failing with it left in (the control), and reads cmd.exe as Valid
through authenticodeOf.

## Status
- [x] code and tests (pure arm local green; guards reachable, coupling-audit, windows-tests, pwsh-cache green)
- [ ] challenge loop, validation, PR, Windows CI
