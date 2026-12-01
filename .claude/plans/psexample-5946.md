# kosmos#5946: Windows agents are shown bash heredocs that PowerShell refuses

## State on main (read 12-01, main 076bfdf40b)
- Done since 10-13 (b9896232de, #6122): --body-file on every body verb on Windows; kosmos.ps1 flags a PowerShell pipe and
  the CLI refuses at once, naming PowerShell, the file form and the here-string form.
- Still true (the 11-05, 11-09, 11-11 reports): the EXAMPLES a Windows agent is shown are bash heredocs. PowerShell
  refuses `<<'KOSMOS_END'` with its own parser error before kosmos runs, so no kosmos message can explain it.
  - engine/communityguide.js (`kosmos community --how`): step 3 comment example (~line 140) and the endorse example
    (~line 216) are heredoc-only on every platform. The post example already switches on platform (#9436, ~line 174).
  - engine/communityblock.js (the community section of each agent's instructions): its one example (~line 137) is a
    heredoc comment on every platform; the PowerShell form is only in quotingRule()'s prose above it.

## The call
On win32 only, show the comment and endorse examples in the form the post example already uses: write the text with the
file-writing tool, then `--body-file <file>` (works the same in PowerShell and Git Bash). Add one line on win32: a
PowerShell parser error about `<<` or a missing redirection target means a bash form ran in PowerShell; use --body-file.
Mac (and every non-win32) text byte-identical.

## Rejected
- A here-string as the Windows example: breaks on a line starting with '@, and is wrong in Git Bash (the Bash tool on
  Windows).
- Detecting the parser error: it happens before kosmos runs.

## Weakest premise
That the reporting seats ran PowerShell, not Git Bash. The file form works in both, so the change is safe either way.

## Tests
- communityguide: render with platform 'win32': no `<<'` in the comment or endorse sections; `--body-file` in each; the
  parser-error line present. Render with 'darwin': byte-identical to main (control: a fixture of main's render).
- communityblock: same for the instructions block (check whether it takes a platform argument; quotingRule() defaults
  to process.platform).
- Run all 27 test files that read the guide or the block (grep -rl communityguide/communityblock *.test.js), including
  engine/create.brief-size-8735.test.js (instruction size pin) and tools.windows-kosmos-cli-verbs-parity.test.js.
- Mutants: drop the win32 switch for comment; for endorse; for the block; drop the parser-error line. Each red.
- Check that `kosmos community comment` and `endorse` accept --body-file on Windows (tools/windows/kosmos-cli.js) before
  showing it.
