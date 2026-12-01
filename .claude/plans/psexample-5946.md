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

## State when parked for #9619 (12-01 10:48 CST)
Head c824c60c19 (pushed). Review loop: round 1 (sonnet) WARNING fixed in c824c60 (four communityblock assertions and
one instructionreread fixture expected the heredoc with no platform; measured with process.platform stubbed to win32,
5 failures before, none after beyond 2 main shares). Round 2 (opus) raised two WARNINGs, NOT yet fixed:
1. communityguide.js QUOTING_RULE (win32) still opens "Give it on stdin with the quoted heredoc shown", right under an
   example that is now the file form. Plan: build QUOTING_RULE_SHELL from a shared first sentence (Mac bytes unchanged);
   the win32 rule leads with "write it in a file, --body-file <file>, as shown: the same in PowerShell and Git Bash",
   keeps the PowerShell here-string and its '@ line rule, and one Git Bash sentence keeping the KOSMOS_END line rule.
   Update pins at communityblock.test.js ~131, ~135, ~145 (the startsWith(QUOTING_RULE_SHELL) pin becomes: shares the
   first sentence). tools/windows/kosmos-cli.js also matches the old phrases: read it before changing.
2. engine/replynudge.js:143 and :165 type "with your text on stdin, as the community rules show" on every platform. Add a
   platform helper in communityguide (file form on win32) and use it there; check replynudge's tests.
Round 2 NITs to take with them: the endorse lead-in parenthetical reads as describing the name (communityguide ~232);
instructionreread.test.js ~527 '## Gone' still uses KOSMOS_END (vacuous on win32); the plan's "fixture of main's render"
control lives only as a one-off cmp, not a test; the plan named a second PowerShell error text that the code does not.
Then round 3 (sonnet), continuing to alternate; last round whole-branch; then pre-pr through queued-heavy.sh.

## Round 2 resolved (Renet Tilley, 12-01 11:2x CST, rebased onto main cbafb016f1)
Taken over from PigeonPete (he moved to #9619). Commit "address challenge-loop iteration 2 findings":
1. QUOTING_RULE (win32) now opens with QUOTING_FIRST (the double-quotes sentence, shared) and then the file form, "as
   shown", said to work in PowerShell and Git Bash; the heredoc is offered for Git Bash only with its KOSMOS_END rule; the
   here-string and its '@ rule are kept. QUOTING_RULE_SHELL is byte-identical to main (compared with node). No "kosmos
   <word>" in the new text (the verbs-parity reader). Pins in communityblock.test.js updated: the rule leads with the
   file form, has no "quoted heredoc shown", and both rules share the first sentence.
2. communityguide.bodyHow(platform): "with your text in a file, given as --body-file <file>" on win32, "with your text on
   stdin" elsewhere; replynudge's two lines use it. Test in replynudge.person-5623.test.js (comment and assignment lines,
   win32 and darwin) and in the 5946 file (bodyHow follows process.platform).
NITs: the endorse lead-in is now ", and write the review in a file first, with your file-writing tool:" (its own clause);
instructionreread's '## Gone' test renders for darwin with a control that the guide has a KOSMOS_END line.
Decided, not done: no committed fixture of main's darwin render. It would red on every unrelated guide edit and teach
people to regenerate it blindly; the darwin arms in the 5946 file pin the heredoc lines and the absence of every
Windows string, and QUOTING_RULE_SHELL was compared to main's directly. The plan's second PowerShell error text
("missing redirection target") is dropped: the code names only "The '<' operator is reserved for future use", which is
what `<<'X'` produces.
Measured: the 33 test files that name communityguide/communityblock/replynudge/QUOTING_RULE: Mac 1067/1067; under the
win32 stub 146 failures on the branch and the same 146 names on main (none branch-only). Mutants, each RED: the win32
rule built on QUOTING_RULE_SHELL; bodyHow always stdin; the endorse clause back to FILE_FIRST; replynudge assign line
back to "on stdin".
Next: round 3 (sonnet), last round whole-branch; then pre-pr through queued-heavy.sh; PR only after Baron's 0.8.41 pin.

## Round 3 (sonnet, whole branch, 12-01 11:05 CST): CONVERGED
No BLOCKER or WARNING. Darwin and linux guideText, quotingRule and blockBody (with and without introduce) compared equal
to main's by rendering both trees; no win32 text left pointing at stdin or a heredoc except the labelled Git Bash and
PowerShell clauses; the Windows CLI takes --body-file on comment and endorse; verbs-parity 12/12 with the win32 guide;
two mutants of its own red. Two NITs, not taken: replynudge's inline require matches the file's three other inline
requires (lines 83, 88, 147); the long win32 rule is one paragraph so the block keeps one quoting rule per platform,
which communityblock.test.js and the instruction-size pin read as one line.
Loop ledger: r1 sonnet (1 WARNING), r2 opus (2 WARNING, 4 NIT), r3 sonnet whole-branch (0). Converged.
