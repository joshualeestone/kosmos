# iosone-8993: one routed iPhone logic build at a time on our own Macs

Asked by Splinter 2026-12-07 11:14 CST, after Josh ran Xcode's first-launch setup on the old Mac and its probe passed on both runners (run 47875933114). Card kosmos#8993.

## Why
Both kosmos-ci runners are on one Mac and both carry the label `kosmos-ci`, so with KOSMOS_CI_IOS_JOBS=build two logic builds can run there at once. That Mac showed macOS's out-of-application-memory box at 11:11 the same day.

## The call
The routed build asks for a label named by a new repo variable, KOSMOS_CI_IOS_LABEL, instead of `kosmos-ci`. The label is put on ONE runner through the API. Routed builds then queue on that runner in GitHub's ordinary queue. Unset, or any value that is not `kosmos-ci-<lower-case letters, digits, dashes>`, is `kosmos-ci`, as before. `ci-runner-setup.sh verify` names such an extra label and no longer calls it a problem.

## Rejected
- A concurrency group on the job. Reasoned from GitHub's documented rule, not measured here: a group keeps one job running and one waiting, and a newer arrival cancels the one waiting. That is a red job for no code reason.
- A wait step inside the job: it would hold the second runner idle while it waits, slowing the node suites the merge pool needs.
- Changing what `register` puts on a runner: the label is one API call on one runner, and a re-registered runner without it is caught by the order of work below (the variable is set only after the label is read back).

## Weakest premise
That one logic build beside one node suite fits in that Mac's memory. This change stops two logic builds at once, not that pair. A routed job dying beside a node suite means the variable goes off.

## Order of work at switch-on (after merge)
1. Add the label to one runner: POST repos/joshualeestone/kosmos/actions/runners/<id>/labels, read it back.
2. Set KOSMOS_CI_IOS_LABEL to it. 3. Read the first routed run's runner name.
To undo: delete the variable (both runners again), then the label.

## Measured
- tools/test-ci-ios-route-8993.sh: all passed, 35 ok. A first form of the label check used the range a-z and let `kosmos-ci-IOS` through (the test caught it); the letters are now spelled out.
- tools/test-ci-runner-setup-4601.sh: all passed, 279 ok. A first form failed 50 cases: grep finding nothing is rc 1 under pipefail and -e; fixed.

## Review 1 (Opus, blind): one warning, four NITs, all taken
- [WARNING, reasoned] `verify` never read KOSMOS_CI_IOS_LABEL, so it could not see the dangerous state (the variable naming a label no online runner carries) and it said "asked for by" of any extra label. Fixed: `ios_label_check` reads the variable, refuses a value ios.yml would ignore, and counts the online runners carrying the label (0 is a problem, 1 is one at a time, more is said). Eight test cases. Mutant (0 carriers read as fine): the test turns red on `ioslabel-none` only.
- [NIT] "red to nobody" for a label no runner has: reworded to pending, pointing at verify.
- [NIT] a refused value was a plain echo: now a `::warning::` on the run.
- [NIT] the case named labels-caps tested an underscore: renamed.
- [NIT, measured] the route test's capitals case could only fail outside the C locale: `route()` now pins a UTF-8 locale.
- Found by me while fixing: `repo_variable` answers `<unset>` for a missing variable, not nothing; handled, and `ioslabel-unset` covers it.
Measured after: test-ci-ios-route-8993.sh all passed; test-ci-runner-setup-4601.sh all passed, 287 ok.

## Review 2 (Sonnet, blind, whole branch): one warning, three NITs, all taken
- [WARNING, reasoned by the reviewer] A variable saved with a trailing newline: `verify` read it through `$( )`, which drops the newline, and accepted it; the workflow saw the newline and refused it, so verify would have said "one at a time" while two builds could run. Fixed in the workflow: trailing newlines are dropped first, so both read one value. Two route cases (one and two trailing newlines).
- [NIT, measured by the reviewer] the fake gh answered the carriers count without running the real jq program. Taken: `jq-programs` prints it and the test runs it against canned runners (an online carrier in mixed case counts; an offline one and a longer label do not; none is 0).
- [NIT] the comment said the capitals case can fail on any machine. Corrected: wherever that locale is installed.
- [NIT] the refused-value warning was said on builds that are not routed. Taken: only when the build is routed; three route cases read the step's log.
Measured after: test-ci-ios-route-8993.sh all passed; test-ci-runner-setup-4601.sh all passed, 289 ok.
The reviewer left a copy of the setup test running after it reported; stopped before these edits.

## Review 3 (Opus, blind, whole branch): no blocker or warning
Measured by the reviewer: the real decide body under bash 3.2 with -eo pipefail in two locales, 26 values (leading dashes, percent signs, a 0xff byte, CR, inner and leading newlines, globs, a 200,000-character label): every run exit 0, one build_runner line, `refused` always defined, the warning only when routed. Seven NITs, none taken, so no line changed after this round:
- the literal value `<unset>` reads as unset to verify and is refused by the workflow (the reader gives one string for both);
- no script-side case for an inner or trailing newline, so the `wc -l` arm has no mutant-killing test;
- the two "says nothing" checks would also pass if the step crashed; "not routed" is checked for the kill switch only;
- the decide comment says a refused value "says so with a warning on the run": true only when routed, and unset never warns;
- "one at a time" counts online runners only; an offline second carrier would change it when it returns;
- with the variable unset an extra kosmos-ci-<name> label on a runner is now fine where it was a problem (intended);
- no length bound on the label.
These go into a follow-up on #8993 with the comment correction first; none changes a verdict on a real value.

## After review 3: pre-pr went red on the pipefail guard (#8195), fixed, so a round 4 is owed
`ios_label_check` tested the shape with `printf | grep -q` under pipefail, which shell.pipefail-ratchet-8195.test.js refuses (a pipe into a reader that can stop early). Rewritten as the same `case` the workflow uses, no pipe, letters spelled out; one rule on both sides now. Three cases added: bare `kosmos-ci-`, a newline inside the value (refused), a trailing newline (the same label). That also covers review 3's NIT about the untested newline arm.
Measured: the pipefail guard 3 pass, 0 fail; test-ci-runner-setup-4601.sh all passed, 292 ok; test-ci-ios-route-8993.sh all passed.

## Review 4 (Sonnet, blind, whole branch, newest commit first): no blocker or warning
Measured by the reviewer: the two `case` rules give identical answers under C and a UTF-8 locale on bash 3.2 (accepted: kosmos-ci-ios, kosmos-ci-a-1, kosmos-ci--; refused: kosmos-ci-, capitals, an inner newline, a leading space, a trailing tab, an accented letter, empty, `<unset>`), and the two bodies are textually the same; the route test passes. One NIT repeated from round 3 (the literal `<unset>`), not taken. No line changed after this round.
