# poolseal2-10544: slice c3a2 of plan poolseal-10544 (kosmos#10544)

This branch builds one slice of a plan that lives in its own file: `.claude/plans/poolseal-10544.md`, converged at its
review round 17. Its "c3a2, the manifest phase (the caller)" part lists this slice's sections, files and checks (C1, C2,
C3, C5, C6b, C8b, C9, C10, C11, C12, C13, C14, C16, the migration). c3a1 (the pool list module) merged as #12132;
c3a3 (the memory measurement) is next.

This file exists because the PR gate looks for a plan named after the branch. The plan itself is not copied here, so it
cannot drift from the one file the slices are built from.
