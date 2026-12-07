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
