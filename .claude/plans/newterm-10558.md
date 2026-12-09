# newterm-10558: the staged-install check proves a new terminal finds kosmos (kosmos#10558)

## Finished looks like
win-setup-staged.yml, on both routes (file, irm | iex), fails unless a new cmd.exe and a new PowerShell, given only the Path a new terminal builds from the registry, find kosmos at the staged version in bin\terminal; and fails if the same probe still finds kosmos with that entry taken out (the control).

## Steps
1. One new step after "Check the staged build installed and the board answers": read the machine and user Path from the registry unexpanded, expand each, wait up to 60 s for the Kosmos entry, probe cmd.exe and PowerShell with only that Path, then the control.
2. Measure it on GitHub's Windows runners from this branch against what staging names (0.8.53): done, run 48222738504 green on both routes, output read.
3. Blind review rounds to convergence.

## Out of scope
The Mac clean-user install (kosmos#10559). An 8.3 short-name Path entry (not what Kosmos.exe writes; measured long form).
