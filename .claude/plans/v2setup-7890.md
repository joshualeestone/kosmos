# v2setup-7890: the staging verification covers the staged installer (kosmos#7890 item 2, slice A)

## The card
"On-box V2 does not yet run the STAGED setup-<v>.ps1 (it runs whatever the site serves). Add a V2 step that
fetches the staged script from the bucket and runs it Intune-style (as a file) and as irm | iex, and record its sha
in the verification record; then -Promote can require the record's installer sha."

## Slices
- **A (this branch):** the record carries `setup_sha256`; V1 checks the staged script against its sidecar
  (automated check `setup`); V2 gains an operator check `installer`, run on a fresh GitHub Windows runner by a
  dispatch-only workflow, never on the release box.
- **B (folded in after review round 2):** `publish-r2.ps1 -Promote` refuses when the record's `setup_sha256` is not
  the staged script's (or `none` when none is staged). Without it, an installer staged after a record of `none`
  (setup-<v>.ps1 is created when absent, under the same zip sha) would publish untested.

## Measured (12-04)
- The staged script is served only from the bucket's root: dl.chaoskosmos.com/setup-0.8.47.ps1 is 200,
  installkosmos.com/dist/setup-0.8.47.ps1 is 404. So V1 reads it from the bucket's root, not from the release base.
- Run 47475333544: on fresh windows-latest runners, the staged script run as a file, and the served one run
  through irm | iex, each installed 0.8.47 and the board answered on 16180.

## Design
1. `tools/lib/win-staging-record.js`:
   - REQUIRED_CHECKS gains `setup` (automated, after `manifest`) and `installer` (operator, after `msg`).
   - `buildRecord({ ..., setupSha })` writes `setup_sha256`.
   - `validateRecord`: a record that says pass must name `setup_sha256` as 64 hex or `none`.
   - An older record (no `setup` or `installer` check) is refused as before for any missing required check, so a
     build verified before this ships is verified again. That is a re-run of the tool, not lost work.
2. `tools/win-staging-verify.js` V1, after `manifest`: fetch `<setupBase>/setup-<version>.ps1` and its `.sha256`.
   - `setupBase` is KOSMOS_WIN_SETUP_BASE, else https://dl.chaoskosmos.com. A test sets it; the release box
     never needs to.
   - Caps: 1 MiB, the small-fetch timeout.
   - Both answer 404: `setup` passes with "none staged; setup.ps1 stays as it is", `setup_sha256` = `none`.
   - A transient answer: cannot-tell, as for the zip.
   - The script hashes to the sha its sidecar names, and the sidecar names `setup-<v>.ps1`: pass, with that sha.
   - Anything else (one of the pair, a mismatch, an empty script): fail, with the reason.
3. The V2 checklist gains step `installer`: run the dispatch-only workflow `win-setup-staged.yml` with the version.
   It runs on two fresh windows-latest runners: the staged script as a file (`powershell -ExecutionPolicy Bypass
   -File`) and through `irm <bucket>/setup-<v>.ps1 | iex`, each with KOSMOS_UPDATE_CHANNEL=staging. Each job
   asserts the script's sha equals the one V1 printed, that the board answers on 127.0.0.1:16180, and that the
   installed manifest is the staged version. Attest installer=pass when both jobs pass, and put the run id in the
   detail.
4. `.github/workflows/win-setup-staged.yml`: `workflow_dispatch` only (inputs: version, zip_sha, setup_sha), so it
   never runs on a push or a PR. Inputs reach the scripts only through env. Before running, it checks that the
   staging pointer still names zip_sha (setup.ps1 installs what that pointer names). The file route hashes the
   downloaded file; the irm | iex route runs in a child PowerShell, as a paste does, and hashes the text irm returned
   before iex runs it (setup.ps1 is ASCII, so text and bytes hash the same: measured, 605f413bab70...).
5. The installer answer is bound to the installer it was given on: `--attest installer=...` needs
   `--for-setup-sha <sha|none>`, and a run whose V1 now reads another installer refuses (exit 3) and writes nothing.
   `setup-<v>.ps1` CAN be replaced (publish-r2.ps1's -ReplaceVersioned, with If-Match), which is why both the
   workflow and the writer check the sha rather than trust the name.

## Calls
- **A fresh runner, not the release box.** The installer replaces the installed Kosmos and moves engine-path; the
  box has one Kosmos. Rejected: running it on the box (the same risk the checklist's STOP exists for).
- **`none` is a pass.** A build staged without a script leaves setup.ps1 alone (#7883), so there is nothing to
  check. Rejected: failing such builds, which would block every rollback to an older build.

## Weakest premise
That KOSMOS_UPDATE_CHANNEL=staging makes setup.ps1 install the staged build (setup.ps1 reads it at line 290 to pick
latest-win-staging.json). The workflow asserts the installed version, so if this is wrong the run fails and says so.

## Tests
- tools.win-staging-verify.test.js: the setup check's pass, none, fail (half pair, mismatch, wrong name, empty)
  and transient arms with a fake fetch; the record's setup_sha256; the checklist names the workflow and the sha.
- The record round-trip through the real gate (tools/win-staging-verified.sh) with the new checks.
- tools/test-promote-channel-win.sh and tools/test-publish-r2-3725.sh build records from REQUIRED_CHECKS, so they
  carry the new checks; run both.
- A test that the workflow has only `workflow_dispatch`.

## Known limits (stated, not fixed)
- A dispatch-only workflow can be started only once it is on the default branch, so neither route has run yet. The
  first dispatch after merge is the real test. Measured parts: the irm | iex child, encoded, run through pwsh 7 on this
  Mac against the live setup-0.8.47.ps1: a wrong sha fails before iex (exit 1); the right one hashes 605f413bab70 and
  runs the installer, whose own refusal on a Mac comes back as exit 1.
- The installer answer is the operator's word, as every V2 answer is; the run id goes in their notes, not the record.
- Records written before this change lack the new checks and are refused: a verified, unpromoted build is verified
  again (no such build is waiting tonight: 0.8.47 is promoted).
- A 401 or 403 on the installer is cannot tell (the host, not the build), like a 5xx.
