---
pre_challenge: true
method: challenge-loop
branch: staleask-10453
diff_hash: ab89350a5de68b4ef3587b4bb3bf919daf6cf2c625e27680111441ee27df3292
validation: passed (9 of 9 in the new test file; 39 of 39 with the neighbouring direct-conversation and room-hold tests; pre-pr passed what it runs, 114 test files and the gates; 22 mutants, each red; not seen with a real agent session)
subdir_audit: passed
timestamp: 2026-12-08T06:04:14Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

kosmos#10453: the person's new post in a project room asks an agent whether it answers its open reported question, once per question, on the post's trailer. Kosmos never clears the question.

#### Iteration 1 (opus)
- [WARNING] A project only carried from an earlier report gated the ask. Fixed: only a named project gates.
- [WARNING] A named project that is no room of the agent's silenced the ask everywhere. Fixed: only a project the member is on gates.
- [NIT] A comment described a held post losing the trailer; a person's post is never held. Taken.
- [NIT] No test of the 80-character cap or the six-hour repeat. Taken.
- [NIT] An unconfirmed line is not marked; two posts in flight can both ask. Accepted: both fail toward asking again.

#### Iteration 2 (sonnet, whole branch)
- [WARNING] A question naming a project archived since was never asked about. Fixed: an archived project does not gate.
- [WARNING] Membership was read through the described project. Fixed: the raw record.
- [NIT] A question naming the parent project is not asked about in a sub-project's room. Accepted, in the plan.

#### Iteration 3 (opus, whole branch, including the commit after round 2)
- CONVERGED: no blocker or warning.
- [NIT] The archive arm writes the record by hand where projects.edit is the shipped path. Accepted: the shapes match today.
- [NIT] One projects read per gated recipient could be hoisted. Accepted: rare path.
- [NIT] A member named __proto__ would be asked nothing. Accepted: harmless.

No code line changed after iteration 3; this commit adds the proof only.
