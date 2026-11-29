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
Only this call site. The class, as measured, is a 5.1 child that runs a cmdlet which breaks under 7's module path
(Get-AuthenticodeSignature, Get-Acl and Get-FileHash broke; ConvertTo-Json, Add-Type, Get-Item and Get-CimInstance did
not). A case-insensitive sweep of engine/ for those cmdlets (and Set-Acl, ExecutionPolicy, Cert:) finds three callers
that start 5.1: runners.js (this one, unprotected), win32update.js and win32recordacl.js (both already delete the
variable). taskguide.js names Get-FileHash in prose for a person; tools/ scripts are run by people and CI, not the board.
NOT measured, named so nobody reads this as complete (review 1): pdfpreview.js and win32agysignin.js start 5.1 with
`-ExecutionPolicy Bypass -EncodedCommand` and the inherited module path. They run Add-Type, which worked; whether that
execution-policy flag needs the Security module under 7's path was not measured. My first sweep for PSModulePath was
case-sensitive and missed the two lowercase deletes, which is why this list was wrong before review.
Rejected: deleting PSModulePath from the board's own process.env at start, which would cover every future caller but
changes what every child inherits, for a class with one known live member.
Deferred (review 1 nit): win32update also imports the Security module by its full $PSHOME path, which would cover a
machine- or user-level PSModulePath that points at 7's modules. Not measured as a case; the delete covers the measured one.

## Test
engine/runners.agysig.win32-9389.test.js: a pure arm (any spelling dropped, the rest kept, the input untouched) and a
Windows arm that forces 7's module path, shows 5.1 failing with it left in (the control), and reads cmd.exe as Valid
through authenticodeOf.

The Windows arm reads System32\cmd.exe, which is catalog-signed: run 46268443591 read it as Valid through
Get-AuthenticodeSignature in 5.1 with PSModulePath deleted. Its Microsoft subject was not printed there; the PR's Windows
run is the first to assert it.

## Status
- [x] code and tests (pure arm local green; guards reachable, coupling-audit, windows-tests, pwsh-cache green)
- [x] challenge loop (3 rounds, converged), full validation (31573 pass, 0 fail), PR #9404
- [x] rebased onto main after #9390 (PR #9394) merged: one conflict, module.exports only; review re-run on the rebased diff
- [ ] Windows CI
