# tagpin-10371: a Linux check run at a pinned cut's tag counts only for the commit the build was cut from

Card: kosmos#10371 (split from #10232).

## Problem
A run dispatched at `archive/<V>-app-commit` counts for a promote of V when its commit is any main commit plus one
version line. Nothing ties it to the build being promoted: another main commit with the same line, or the earlier
cut's tag after a re-cut of one version, would vouch too.

## What the manifest names (the card's weakest premise, measured)
`app.commit` in the signed Linux manifest is the VERSION commit, not its parent. 0.8.50, the one pinned cut with a
Linux build: the served manifest names cb0ea13b4d32, and the remote tag archive/0.8.50-app-commit is cb0ea13b4d32.
So the run's own commit is compared with it, the simpler form the card asks for.

## Change
1. `tools/promote-channel.sh`: reads app.commit from the Linux manifest promote_linux_prepare has just verified, only
   when the manifest names this version and this sha256 and is not dirty, and passes it on as a third argument.
2. `tools/linux-check-runs.sh`: a tag run counts only when its commit equals that argument. Without the argument no tag
   run counts (the refusal says so). A run on main counts as before.
3. Tests in the two existing suites; one sentence in docs/staging-channel.md.

## Decided
A missing commit refuses the tag run rather than letting it through: the caller that matters always has one, and a hand
call that forgets it is told what is missing. --skip-linux-check still overrides, loudly.

## Weakest premise
That every later cut keeps writing the version commit into app.commit. If it ever named the parent, tag runs would be
refused (fails closed), and the message names both commits.

## Done when
A promote of a pinned cut counts a tag run only for the commit its manifest names, with a test where a run on another
main commit is refused (both in the suites). Tooling only: no product byte changes.
