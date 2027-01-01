# winlag-gapalarm: the gap alarm also says when Windows falls behind

Task 8 of Kosmos Self Improving (Liu Kang, 2026-12-31). latest-win.json stayed at 0.8.79 through
0.8.80, 0.8.81 and 0.8.82 while the Mac and Linux pointers moved, and nothing said so: the gap alarm
(tools/gap-alarm.js, kosmos#1050) counts main, staging and prod only.

## Finished looks like

1. Every gap alarm message carries a Windows line: the served Windows version, how many versions it
   is behind the Mac prod build, and for how many hours (from when the first Mac build Windows lacks
   was cut).
2. Windows trailing by more than one version, or by any version for more than 24 h, is an alarm reason
   of its own (`windows-behind`), so it posts, repeats daily and clears like the other reasons.
3. A Windows read that fails never turns the Mac verdict into could-not-tell; it is named in the
   Windows line instead, and after 24 h of failing it is the reason `windows-unknown`.

## Design

- Read `latest-win.json` (the Windows prod pointer) beside the two Mac pointers. Its `version` is all
  that is used: the Windows build's manifest lives inside the zip, and downloading a zip each hour to
  read it is not worth it.
- Versions behind: the version list comes from main's first-parent history of package.json (each
  release bumps it once). The count is the versions after Windows's, up to and including the Mac prod
  version, that the Mac actually published (a bump that was never cut has no Mac manifest and does
  not count; review 1). A Windows version missing from that list is could-not-tell for Windows.
- Hours behind: from when this alarm first saw Windows behind, kept in the state file as
  `winBehind`. Not from a Mac manifest's `built.at`: that is the STAGING cut, a build can soak in
  staging for days, and Windows is promoted on its own after the Mac, so the cut time would alarm on
  the first run after almost every promote of a soaked build (review 7). An earlier version took the
  later of the two clocks; the final reader showed a newly cut build then pulls the hours back down,
  so a lag ratcheting one version at a time never alarmed. The clock restarts only once Windows has
  caught up. The cost: a first run starts the hours at zero, so a one-version lag older than the
  alarm's own memory waits up to 24 h. More than one version behind alarms at once either way.
- Thresholds: `winVersions: 1`, `winHours: 24`. A one-version lag for a few hours is the normal state
  during a cut (Windows is published after the Mac), so neither alone alarms at one version within a
  day. Three versions over two days, today's case, alarms.
- Windows staging (`latest-win-staging.json`) is not measured: the question asked is whether Windows
  users fall behind Mac users, which is the prod pair.

## Rejected

- Making a failed Windows read a run-wide could-not-tell: a CDN hiccup on one file would silence the
  Mac alarm, which is the alarm that exists for good reason.
- Version-number arithmetic (0.8.82 minus 0.8.79): breaks at a minor bump and counts versions that
  were never cut.

Cost of review 1's fix: one Mac manifest read per version Windows lacks (one to three in practice).
Review 2: at most 10 such reads a run; a version past that, or one whose manifest read fails other
than by 404 (no built.at included), counts as published. Both lean toward alarming,
and the message says how many were counted unread (review 6), so a count inflated by a CDN outage is
visible.

## Weakest part

Was: a Windows read that keeps failing would only be said when something else posted. Reviews 2 and 3
both raised it, so I reversed that: a Windows reading could-not-tell for more than 24 h is the reason
`windows-unknown` (its start is kept in the state file as `winUnknownSince`), and it posts, repeats
and clears like the others. It still never makes the Mac verdict could-not-tell. `--check` writes no
state, so it never shows windows-unknown.

What is weakest now: the hours are the alarm's own memory, so a lag that began before the alarm was
installed, or while it could not keep state, is under-counted; with no state kept only more than one
version behind can alarm, and the once-a-day post says so. A version on
main with no Mac manifest is skipped as never cut, which a pruned or renamed manifest looks the same
as; the message names how many were skipped (review 5), so a count that leans low is visible. A
Windows read that fails only some hours restarts the 24 h windows-unknown clock at each good read:
each good read is a real measurement. Would change my mind: the release owner wanting a promote time
written on the prod pointer, which would give a measured clock instead of a remembered one.

## Validation

`node --test tools.gap-alarm.test.js` (run by name), then the full suite through the challenge loop's
validation, which includes the guards that read every test file. The full suite waited for the 0.8.83
lift (Liu Kang m11599, lifted m11619). The final reader's findings (after the 8-round cap) were fixed
with the test file and the full suite, without a further review round.
