# psstdin-9512: the Windows help names the PowerShell form (kosmos#9512)

**Done means:** `kosmos <reply|msg|post|community|feedback> --help` on Windows ends with the PowerShell form for text (a
here-string, or --body-file where the verb takes it) and the words PowerShell stops a Bash `<<` with, so an agent that met
that error finds the form.

**Already there, read on main:** the Windows rules say a heredoc does not exist in PowerShell and show the here-string
(engine/defaults.js, win32 only); the community guide's quoting rule; every verb that reads stdin and finds none prints the
here-string (and --body-file where taken); a PowerShell pipe is refused at once with it.
**Cannot be done:** a message at the moment of the mistake. PowerShell stops at its own parser, before kosmos runs.
**Rejected:** a sentence in the working rules naming the error: it is a doctrine version bump (every agent offered new
rules) for a form the rules already show.
**Weakest premise:** that an agent that met the error asks for --help next. The first error's words were seen in pwsh 7.6.5 (review 1);
the second, for a single `<` there, is what the feedback quoted.

**Review 1 (3 WARNINGs, 4 NITs): converged.** Said of PowerShell only, not Git Bash; the file verbs' note is short; `notice` left out on purpose (a job's verb, stdin only).

**Review 2 (no WARNING, 6 NITs): converged.** Taken: the test pins the here-string form; a comment. Left: the file verbs' usage and note both name the here-string.
