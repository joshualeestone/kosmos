# kosmos#8451, the last item: the Windows arm of the other nine command-splitter tests

`engine/hookscripts-win32-5774.test.js` had a Windows arm for three of the twelve parser tests in
`engine/hookscripts-5774.test.js`. This adds the other nine (reviews 6, 7, 8, 10, 16, 17, 19, 23, 25) and the cases the
first three left out. POSIX-rooted forms (/opt, /tmp) stay with `startcommands.gitbash-8451.test.js`, since what they
mean depends on where Git is installed.

## What they found

1. **Windows: many scripts named through a known folder were neither named nor reported.** Kosmos fills in the variable
   as C:\... and those backslashes were lost when the word was read again (bash -c, a here-string, trap, a value in an
   assignment), and hid the path from checks for a slash (code after -e or -c, awk's program, a glued -r, --from=).
   `shellValue` fills it in with forward slashes instead, the same file, as Git Bash does with /c/...
   Rejected: rewriting only lines read again (the first version); review 1 found five more places.
   Review 2 caught what that first lost: a folder put on PATH through a variable Git Bash does not convert, which the
   split at the colon had named by luck. Each drive folder in a PATH is now named whole too, on its own drive.
   Review 3 caught a folder that is a drive's root: H:\\ and /x.sh make H://x.sh, which read as a web address.
   Two more fixes the same cases needed: a backslash typed in an assignment's value is real (bash does not read a value
   twice), and a path inside code keeps its drive, so a home on D: is not read on the agent folder's C:.
2. **Every system: eval was not read.** Its arguments are read as a command line, with its input. A part made when the
   command runs is reported and the rest is still named. A folder it puts on PATH is searched by what follows, and a
   folder it moves to is one Kosmos does not follow from there.

## What to know

- An agent whose settings have a hook with `eval "$(...)"` now has its guard reported as not whole. That is true, and
  it was silent before.
- Drafted on a Mac with a stand-in (platform reported as win32, path.win32 for the parser). The stand-in is not proof:
  the Windows CI job runs this file for real, because its name carries win32.

## Not covered

- What bash really runs when a variable Git Bash does not convert loses its backslashes (a file of that odd name).
- What eval's text does to the rest of the line beyond a cd or a PATH (an alias, a function, another variable).
- `PATH+=:/p` is not read as a PATH, with or without eval. A value with a space in an assignment is cut at the space.
  Both were so before, on every system.
- A network share inside code handed to a program (`awk "... \\server\share\x"`), since `//` is also an operator there.
