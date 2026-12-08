# shellmac-10214: the macOS shell job can follow the node part to the self-hosted Mac

Card: kosmos#10214 (Angel, on Splinter's ask 2026-12-06 05:26 CST). Part of the hosted-Mac backlog on #9889.
Built stacked on Mona's #10163; that merged 12-06 19:00 CST, and this branch is now rebased onto main with only its own commits.

## Finished looks like

A repo variable can send `suite (shell macOS)` to the self-hosted kosmos-ci Mac, under exactly the rules the node part
already follows there (switch `KOSMOS_CI_RUNNER=on`, own code only), and with the variable as it is today nothing about
where any job runs changes. A guard pins both, and fails when either is broken.

## Change

- `test.yml` scope: the existing `KOSMOS_CI_SHELL_SHARDS` variable accepts one more whole token, `mac`. When it is named and
  the node part is routed to the self-hosted Mac, scope outputs `shellmac_runner` = that runner; otherwise
  `"macos-latest"`. The log line names where the macOS job goes.
- `tools/ci-runner-setup.sh`: its shards preflight refuses `mac` too, so its parse matches test.yml's; pinned in
  `tools/test-ci-runner-setup-4601.sh` (see Review 2).
- `test.yml` suite runs-on: the macOS shell job (`matrix.platform == 'mac'`) takes `shellmac_runner`, and `macos-latest`
  when scope gave none (scope failed or timed out), the same fallback the node part has.
- `tools/test-ci-runner-route-5488.sh`: the text pin of runs-on and the scope outputs; the evaluated runs-on (`SM` when
  set, `macos-latest` when empty); eight new routing cases through the REAL scope body: unset, `mac`, an own PR, a fork
  PR, the switch off, no `mac` token, `macOS` (not the whole name), and `mac` alone leaving shell 1/2 on ubuntu.

## Measured (on the card)

60 finished test runs since 01:26Z 12-06: `suite (shell macOS)` waits a median 254 min on hosted Macs and runs 13.7 min;
the node shards wait a median 318 to 367 min on our two kosmos-ci runners. So tonight the self-hosted Mac is the
longer queue, and the token must NOT be set until #10163's split is on and that queue is measured again.

Perturbations (committed first, restored from a scratch copy): deleting the `sm="$mac"` line made the two "routed" cases
red; deleting the runs-on alternative made the text pin red.

## Rejected

- A new variable of its own: one more switch to keep in step; the shard list already means "which shell jobs join the
  node part on the Mac".
- An automatic fallback to hosted when the Mac is offline: listing runners needs a repo-admin token, which GITHUB_TOKEN
  is not. That is Josh's to grant (sentence on the card); not built.
- Building on main now and rebasing after #10163: the same review twice through a long queue.

## Accepted limits

- No automatic fallback: a job routed to an offline Mac waits (up to GitHub's 24 hours) until someone sets
  `KOSMOS_CI_RUNNER` to anything but `on`. The node part already waits the same way, and the required `test` check
  already needs it, so routing this job adds no new way for `test` to hang. (`test` IS required: the main ruleset's
  required_status_checks read `test`, `windows`, `scope` on 2026-12-06 05:57 CST. test.yml's comments at its top and
  near `test` saying no check is required predate that ruleset; review 3 read them and doubted this line.)
- Whether the macOS-only commands all pass on the self-hosted Mac is unmeasured: they ran there inside `test:shell`
  before #6791 split them off, but not since. The first routed run is the first reading.
- Pull requests lose the cut's shape for the macOS-only commands once routed: run-tests.sh runs the shell part plain on
  any runner that is not GitHub-hosted (#6977), and these commands run nowhere else on a pull request. A failure that
  shows only inside a cut then surfaces at a cut's step 3 rather than on its pull request. Shards 1/2 and 2/2 already
  accept this when routed; `mac` extends it.

## Review 1 (fixed)

- (Superseded at the 12-08 rebase.) Review 1 limited the checkout's `blob:none` filter to GitHub-hosted runners, so a
  reused self-hosted workspace would not turn partial under the node jobs. Main's #9889 has since made every suite job a
  partial clone on purpose, and fetches the one past file it reads (the merge base's web/index.html) in its own step. So
  this branch now takes main's checkout as it is, and the guard line that pinned the hosted-only filter is removed.
- The suite comment that said the macOS-only commands never run on the self-hosted Mac now says when they can.
- The "set but names no shard" log line says where each job stays.

## Review 2 (fixed)

- tools/ci-runner-setup.sh's shards_check (the runner-setup preflight) counted only 1/2 and 2/2, so it would have passed
  `KOSMOS_CI_SHELL_SHARDS=mac` while test.yml routed the macOS job to the box. It now refuses `mac` too; its parity
  test runs the real decide step on `mac`, `1/2,mac`, `mac,` (routed, refused) and `macOS` (neither).
- The scope comment names `mac` among the tokens.

## Before setting `mac` (the #4601 conditions at the variable apply to it, and most to it)

The token is one of the shard names #4601's comment covers: leave it unset until (1) a second kosmos-ci runner is on
another Mac, or at least another user, and (2) someone has read what each command in tools/shell-macos-only.txt
touches outside its temp folder and confirmed the CI user is not the machine owner's. `mac` is the riskiest shard for
(2): its list is the launchd, pmset, plutil, codesign and process-sweep set, including tests of the CI runner's own
setup. That read is not done here; it is the first step of turning `mac` on, owned by whoever sets the variable.

## Weakest premise

That the macOS-only commands neither disturb the shared Mac and the node job running beside them, nor need something
the hosted image has and the self-hosted Mac lacks. Neither is measured; the #4601 read above covers the first. Measure it
with one routed run, after telling Baron, before leaving the token set.

## What would change my mind

The kosmos-ci queue with #10163's split on still at or above the hosted shell macOS wait: then leave the token unset.
