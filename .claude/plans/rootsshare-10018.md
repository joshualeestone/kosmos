# print-roots: an admin share by any host's name, and two more mover variables (kosmos#10018)

Built on roots-rest-10018 (#10181). Both items came from the blind round on that stack of 2026-12-07 and were left
out of it so it could merge as reviewed.

## Change
1. `winUnmapped` (tools/print-roots.js) is also true for a drive's admin share on ANY host (`\\host\C$`, with or
   without a path under it). This computer's own name reaches its own drives that way (`\\MYPC\C$\Temp` is
   `C:\Temp`), and here the name cannot be told from another computer's, so a sandbox folder written that way is never
   taken as the sandbox's own. `winLocalForm` is unchanged: such a spelling is still left as written.
2. `TUNNEL_ORIGIN_CERT` and `TF_CLI_CONFIG_FILE` join the variables that move a sign-in place (the row with
   `CARGO_HOME`), for the two places #10181 added (`.cloudflared`, `.terraform.d`).

## Measured
- Before: a data folder at `C:\Temp` flags three rows, the same folder written `\\MYPC\C$\Temp` flags none (the
  reviewer's read-only probe). After: `trustedOwn` is false for eight spellings of a drive admin share, upper and
  lower case, bare, under `\\?\UNC\`, with forward slashes, and a decimal host.
- Controls that still pass as the sandbox's own: `\\server\share\mine`, `\\server\C$x\mine`,
  `\\server\share\C$\mine`, a plain drive path, its long-path form.
- The new assertions go red without the new rule (61 pass, 1 fail), and the variables test goes red without the two
  names (61 pass, 1 fail). With both: 69 tests, 62 pass, 0 fail, 7 Windows-only skipped (on a Mac).

## Rejected
- Reading `COMPUTERNAME` or `os.hostname()` to recognise this computer's own name: a report for Windows written on
  another computer has neither, and a name is one more spelling to get wrong (short name, full name, an address). Refusing
  every drive admin share needs no name.
- Mapping `\\host\C$\x` to `C:\x`: wrong whenever the host really is another computer.

## Limits and weakest premise
- Cost, on the safe side: a sandbox really kept on another computer's `C$` now reads as not its own.
- Not run on Windows: whether Windows accepts odd host spellings of loopback (a decimal address). They are refused
  either way, as drive admin shares.
- Reasoned, not checked against the tools: that those two variables are the ones cloudflared and Terraform read.
  Weakest premise. If wrong, the cost is a row for a variable nobody sets.
- Not every variable of every tool is listed; the file header's limit stands.

## Review 1 (Sonnet, blind): three warnings, one root cause, fixed
- The rule needed exactly one separator between host and share and an exact `C$`. Still passing as the sandbox's own
  (measured by the reviewer): a doubled or mixed separator (`\\MYPC\\C$\x`), a dot or space ending the share's name
  (`\\MYPC\C$.\x`), a doubled separator after `\\?\UNC`, and `\\MYPC\ADMIN$\x`.
- Now the share's name is read the way Windows reads the path (a run of separators is one; the dots and spaces that
  end a name are dropped), and ANY share whose name ends in `$` is refused, not only a drive's.
- Eight more refused spellings and three more controls in the test. Two mutants each give 61 pass, 1 fail: no
  trimming (fails on `C$.`), runs of separators not joined (fails on the doubled separator).
- Reasoned, not run on Windows: that Windows drops trailing dots and spaces in a share's name. If it does not, the
  cost is on the safe side (a share really named `C$.` is refused).
- The two variables: no defect found; the reviewer measured a file inside the sandbox not flagged, a file at the
  real place flagged, and a link to a real file flagged.

## Review 2 (Opus, blind): three warnings fixed, NOT yet re-reviewed (parked 2026-12-07 10:42 for the hosted-Mac queue)
- Three or more separators at the start slipped past the prefix tests (`\\\?\C:\Users\me` read as a share named C:
  on a host named ?). Now never judged, so never the sandbox's own.
- The controls for a host that only starts like a loopback name had moved to the refused list; two are back as
  shares without a $ (`\\localhost2\share\mine`, `\\127host\share\mine`).
- The comment on the two variables said TF_CLI_CONFIG_FILE moves ~/.terraform.d. It moves ~/.terraformrc, which is
  not walked. Comment corrected; adding that file to the walked places is left for a later slice.
- Also taken: the host is trimmed before the loopback test, a `.` or `..` name is not followed, a stream suffix after
  the $ counts, and trustedOwn refuses before landing() so no share name is looked up.
- Test file: 69 tests, 62 pass, 0 fail, 7 skipped on a Mac. Mutants for these lines NOT run yet. Next: mutants, then
  round 3 (Sonnet), whole branch.

## Mutants for the review 2 lines (run 2026-12-07 11:00 CST, local, not pushed: push pause)

Each applied alone to `tools/print-roots.js`, file restored after, `tools.print-roots-9942.test.js` run whole (62 pass with no mutant):

| mutant | result |
|---|---|
| three leading separators no longer refused | killed (61 pass, 1 fail) |
| a dot-only or empty name no longer refused | killed (61 pass, 1 fail) |
| host not trimmed before the loopback test | killed (61 pass, 1 fail) |
| stream suffix after the share's `$` not read | killed (61 pass, 1 fail) |
| loopback host not anchored at its end | killed (61 pass, 1 fail) |

Still owed: review 3 (whole branch, Sonnet), the proof file, pre-pr, then the pull request stacked on #10181.

## Review 3 (Sonnet, blind, whole branch, 2026-12-07 11:10 CST): no blocker or warning

Measured by the reviewer: about 60 inputs to `winUnmapped`; the test file 69 tests, 62 pass, 0 fail, 7 skipped. Two NITs, neither taken, so no line changed after this round:
- [NIT, reasoned] The `winUnmapped` line at the top of `trustedOwn` cannot fail on a Mac: with a platform other than the host's, `trustedOwn` returns through `trustedOwnAt`, which refuses the same paths. On Windows it only moves the refusal ahead of `landing()`. Not taken: the 7 Windows-only tests are where it would be covered; a follow-up for the Windows runner.
- [NIT, reasoned] The comment says a path of three or more separators "is not judged at all" and the code refuses it. Both mean not trusted. Not taken here: a comment change is a changed line and would need its own round; folded into the next slice.
- Observation, measured: a loopback administrative share is rewritten to its drive path and judged there, as the neighbouring test says. Deliberate.
