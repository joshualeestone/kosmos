# winreach-11289 (kosmos#11289, follow-up to PR #11293)

Asked by Splinter 2026-12-16 19:20: PR #11293 skips the cli.unknown-flag-4889 "reaches the network" controls on Windows,
because under Git Bash install/kosmos probes with /usr/bin/curl, which a hosted Windows runner does not have, so the
arms never connected. Make network-reaching controls real on Windows.

## Call

Run the same arguments through the CLI a Windows computer actually runs, tools/windows/kosmos-cli.js, as a real
`node` process (no shell), with KOSMOS_PORT pointed at a local server that records every request. Each CONTROL arm
must not be refused and must send at least one request there; one REFUSED arm against the same server must send none.
New file tools.windows-kosmos-cli-reaches-11289.test.js; the tools.windows-* name puts it in the Windows CI job without
a windows-tests.js entry, and it runs on the Mac and Linux too.

Covered: the Mac file's 17 REACHES arms, its review 4 CONTROL (4 forms; community post and comment are already in
REACHES, so 2 new) and review 6 CONTROL (3 forms), 22 arms in all.

## Rejected

- Making install/kosmos connect under Git Bash (use PATH curl, or an override variable). It tests a script no Windows
  user runs, and loosening the /usr/bin/curl pin, or adding a test-only knob, changes the Mac CLI to serve a test.
- Removing #11293's skip. It stays: those arms run install/kosmos, which Windows never runs. This file is the Windows
  coverage instead.

## What it proves, and what not

The recording server cannot prove it is the board, so a verb that sends a token stops at its board check (GET
/api/board-proof); task hold sends no agent token, and the test's data folder holds no board token, so it sends its POST
straight away (by design: no token, nothing to protect). An arm therefore proves the argument passed the option check and went to the network, the same claim the Mac arms make with
"not running". What a send carries is tools.windows-kosmos-cli-unknown-flag-4889.test.js's job (a scripted fetch);
that file has 14 of the 17 REACHES forms, and this one adds network coverage for the other 3 (report --auto,
community post --topic, community comment --reply-to).

## Weakest premise

That Splinter wanted Windows to exercise the CLI Windows runs, not install/kosmos itself. Told him at 19:21; if he
meant the script, the rejected option above is the route.

## Checks

Review round 1: stdin is now ended for each child (a verb that looks for text there is not left waiting), and the first
request must be the CLI's own (the board check, or task hold's POST).
Review round 2: that check is exact per arm: the board check first for every verb that sends a token, task hold's own
POST first for task hold alone, so a token sent before the check would go red (perturbed: swapping which verb is
expected to skip the check turned both arms red).

- Mac: 23 of 23 pass in about 2 s.
- Perturbation: KOSMOS_PORT at a dead port, 22 controls fail and the refusal arm passes.
- Windows: the PR's Windows CI job (hosted runner) runs the file.
