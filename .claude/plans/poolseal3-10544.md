# poolseal3-10544: slice c3a3 of plan poolseal-10544 (kosmos#10544)

This branch builds one slice of a plan that lives in its own file: `.claude/plans/poolseal-10544.md`, converged at its
review round 17. Its "c3a3, the memory measurement (measurement only)" part lists this slice's sections, files and
checks: section 8's tests-only `deps.memoryAt` seams (after-stringify, after-post, upload-before-ask, after-batches,
after-manifest-names), the engine checks M2a, M2b and M2c (M2c, a source check that each site is its one canonical synchronous call line between its neighbours, added in code review), and M2, the recorded measurement, whose harness lives in the
session scratch folder, not in the repo. c3a1 (the pool list module) merged as #12132; c3a2 (the manifest phase) is
#12134. c3a3 gates nothing in c3a; its figures feed slice d's memory gate (section 8). M2 reads memory at the five seams
only: its part (ii) figure, 902.4 MiB, is the peak at the seams, no seam reads the manifest PUT in flight, and so it
does not establish part (ii) under 1 GiB (section 8; slice d measures the PUT in flight first).

This file exists because the PR gate looks for a plan named after the branch. The plan itself is not copied here, so it
cannot drift from the one file the slices are built from.
