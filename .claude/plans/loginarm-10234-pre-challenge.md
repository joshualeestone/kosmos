---
pre_challenge: true
method: challenge-loop
branch: loginarm-10234
diff_hash: 7a8d8350d928f96d5f3af32028f96b9ef98c13c61787b5baee5e99d57159ba9a
validation: passed
subdir_audit: passed
timestamp: 2026-12-06T18:15:07Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes. Round 4 (opus, whole branch, nothing pre-cleared) found 0 findings.
**Fixed:** every WARNING from rounds 1 to 3, and the NITs that touched correctness or log text.
**Validation:** a production dispatch after each round. Final head green (run 47683820323). Controls red on `bash -lc` (run 47683528439) and on a missing installer line (run 47683069084). Round 4 also simulated the step's own lines under `bash -e` for five cases, the trap restore included.

Reviewers alternated models: sonnet, opus, sonnet, opus.

### Per-Iteration Breakdown

#### Iteration 1

- [WARNING]: "hard again on its own" was false, because the installer-line check read only `~/.bashrc` and `~/.profile`. Fixed: it also reads the login file.
- [WARNING]: the comment was stale and contradicted itself. Fixed: rewritten.
- [WARNING]: the skip message claimed things nothing measured. Fixed: it checks whether the file sources `~/.profile` or `~/.bashrc`.
- [WARNING]: the skip left no trace beyond the log. Fixed: a warning annotation and a run-summary line.
- [NIT]: the header rule named a build, but the step named a card. Fixed: "build (or, before it ships, which card)".
- [NIT]: an unreadable login file. Not changed: the runner's user owns the file.

#### Iteration 2

- [WARNING]: the login arm was never checked on the only machine this runs on. Fixed: the runner's login file is set aside for the `bash -lc` probe only, so both arms are hard checks.
- [NIT]: `~/.bash_login` counted even when bash would not read it. Fixed: only the login file bash reads first counts.
- [NIT]: "A login shell (reads ~/.profile)" was inaccurate. Fixed.
- [NIT]: two comment sentences contradicted each other. Fixed.
- [NIT]: the sourcing pattern matched comments. Fixed: it matches source lines only.

#### Iteration 3

- [WARNING]: the sourcing pattern missed the `&& . ~/.bashrc` and `then . ~/.bashrc` forms. Fixed: wider pattern, checked on eight shapes.
- [WARNING]: the summary could be read as "the installer wires login shells". Fixed: the notice now says it does not test the installer's wiring for such a file (#10237).
- [NIT]: restore robustness. Fixed: an EXIT trap, and a refusal if the set-aside name already exists.
- [NIT]: the notice's tense. Fixed.
- [NIT]: the image version in the comment. Kept as provenance.
- [NIT]: `.bashrc_extra` matched. Fixed by the word boundary.

#### Iteration 4

- No findings. Reviewer's one uncounted observation: a home holding both `~/.bash_profile` and `~/.bash_login`. No runner has that.
