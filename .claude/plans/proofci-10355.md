# proofci-10355: a check on GitHub's side that a pull request's review proof matches its own diff

Card: kosmos#10355. Ruled by Splinter 2026-12-07 07:29 (step 2 of his ruling on the run-time check page): what is
protected is a change MERGING unreviewed, so the complete check goes on GitHub's side; the client gate stays an early
refusal for accidents.

## What it is

- `tools/proof-check-10355.sh <repo> <base ref> <head sha> <branch>`: applies the pre-PR gate's own proof rules to
  `.claude/plans/<branch>-pre-challenge.md` at the head (front matter as the gate's extract_field reads it, branch
  field, method, override, a body of at least 15 lines with review markers) and the diff hash: sha256 of
  `git diff <merge-base>...<head> -- ':!<proof>'`, retried with ids at 7 to 16 and full (kosmos#6002).
- `.github/workflows/proof-check.yml`: `pull_request_target`, so the script that runs is main's, never the pull
  request's. The pull request's commits are only fetched and read. `contents: read`, no secret, credentials not
  persisted. Report-only (green with a warning) unless `KOSMOS_CI_PROOF_CHECK=enforce`.
- `tools/test-proof-check-10355.sh`, in `test:shell`: 34 arms.

## Measured before building

The hash reproduces on a GitHub ubuntu-24.04 runner (git 2.56.1) from a pull request's head and its merge-base, for
three merged pull requests (a rename, a large one, 40 binaries), full and blobless clones (probe run 47833823492).

## Measured after building, report-only over the last 40 merged pull requests

33 green, 7 red. Of the 7, at least 5 merged code changed after the proof was written with no new proof (3 by later
commits, 2 by a rebase whose conflict resolution changed real lines, measured with Renet's pre-rebase commits). The
other 2 are not yet traced. Enforce stays off until they are (Splinter 08:13).

Known false red, by construction: a rebase that changes no added or removed line still changes the diff's index
lines and context, so the hash no longer reproduces. None measured among the 40; it is why enforce waits.

## Reviews

Three blind rounds (Sonnet, Opus, Sonnet). Round 1: BLOCKER, the pull request ran its own checker (fixed with
pull_request_target). Round 2: no blocker; looser than the gate, workflow-command injection through a printed field,
attributes, fetch race (all fixed). Round 3: Ship yes; trailing blank lines and the 15-line edge (fixed). Every
fix has an arm, and every arm was checked against a mutation of the code it guards.
