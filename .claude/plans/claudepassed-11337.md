# claudepassed-11337: the promote publishes dist/claude-passed.json (kosmos#11337)

Slice 2b of #10781, the release side. Decided in Fleet Builders 2026-12-16 22:10 to 22:12 (Baron and Angel, m15934 to m15937).

## Goal

Boards read `https://installkosmos.com/dist/claude-passed.json` (PR #11335) on every channel to learn which Claude Code version passed the #10779 screen check. Today it answers 404. The #10779 watch (tools/claude-redraw.js, on the fleet Mac) writes `~/.local/state/claude-redraw/claude-passed.json` as exactly `{"version":"x.y.z"}` plus a newline (Angel's branch claudepassed-10781).

## Decisions

1. One writer on the release host: the release tooling publishes the file, the watch never uploads it.
2. Published at the PROMOTE, not at the staging cut. Boards on every channel read one URL, so publishing at the cut would move production boards before the Kosmos build tested with that version is promoted. Cost accepted: staging never gets a passed version ahead of production.
3. It is committed in the promote's own pointer commit (tools/promote-run.sh), so it is in the site's git history and a rollback is a revert. A promote deploys the committed tree (git archive), and `dist/claude-passed.json` is not ignored by the site's .gitignore or .vercelignore (checked on the site checkout).
4. It never stops a promote. Missing, unreadable, malformed (anything but exactly `{"version":"x.y.z"}` with at most one trailing newline, at most 64 bytes, no leading zeros), or lower than the published version: the published copy is left and one `claude-passed:` line says why.
5. A lower version is published only with `--claude-passed-lower`, which is refused without `--claude-passed`.
6. An unpushed promote commit from an earlier run that also carries the file is pushed like the pointers (the ahead-of-origin filter allows it), but only if the carried file still reads as exactly `{"version":"x.y.z"}`; otherwise the run stops before anything is pushed.
7. A re-run whose pointers an earlier run already committed (pushed or not) never adds the file: it goes out only in the same commit as the pointers it was approved with. Publish it at the next promote.

## Not in this change

- Copying the watch's file from the fleet Mac to Mortals before a promote: that is the promote launch script on the fleet Mac, outside the repo.
- Angel's watch side (claudepassed-10781) and the board reader (PR #11335).

## Tests

tools/test-promote-run-10350.sh section 11: a control without the flag, publish in the pointer commit, six malformed bodies, two trailing newlines, longer than 64 bytes, a missing file, equal, lower (refused, compared as numbers), lower with the override, higher, the unpushed-commit recovery, and the usage error. Mutants: dropping the file from the ahead-of-origin filter reds the recovery arm; removing the lower check reds the lower arm.
