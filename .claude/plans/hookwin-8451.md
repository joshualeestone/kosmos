# kosmos#8451, the last item: the Windows arm of the other nine command-splitter tests

`engine/hookscripts-win32-5774.test.js` had a Windows arm for three of the twelve parser tests in
`engine/hookscripts-5774.test.js`. This adds the other nine (reviews 6, 7, 8, 10, 16, 17, 19, 23, 25) and the cases the
first three left out. POSIX-rooted forms (/opt, /tmp) stay with `startcommands.gitbash-8451.test.js`, since what they
mean depends on where Git is installed.

## What they found

1. **Windows: a script named through a known folder in a line that is read twice was neither named nor reported.**
   Kosmos fills in the variable (C:\...), and the second read (bash -c, a here-string, trap, a value in an assignment)
   takes the backslashes as quoting. `forReread` writes each known folder in the line with forward slashes first.
   Rejected: reading the line both ways. The other reading names only what bash makes of a variable Git Bash does not
   convert (C:Workada/x.sh), which the parser skips as a package specifier, or a junk folder after a cd.
2. **Every system: eval was not read at all.** Its arguments are now read as a command line, as trap's is. One built
   when the command runs is reported, and so is a cd or a PATH= inside it, which move the rest of the line.

## What to know

- An agent whose settings have a hook with `eval "$(...)"` now has its guard reported as not whole. That is true, and
  it was silent before.
- Drafted on a Mac with a stand-in (platform reported as win32, path.win32 for the parser). The stand-in is not proof:
  the Windows CI job runs this file for real, because its name carries win32.

## Not covered

- What bash really runs when a variable Git Bash does not convert loses its backslashes: a file of that odd name.
- What eval's text does to the rest of the line beyond a cd or a PATH (an alias, a function, another variable).
- `.` and `source` of a file that moves the folder, as before.
