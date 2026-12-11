#!/bin/bash
# kosmos#3973, #4119, #9889, #10732: install tmux and the system libraries the Playwright browsers need on a hosted
# Ubuntu runner, keeping every downloaded package in ~/apt-keep for actions/cache. The browser checks run it before
# the checks, and the apt-keep seed workflow runs it on main so pull requests start from main's kept set.
#
# Why kept (kosmos#10732): about 177 MB, one package at a time from one mirror, and a slow mirror ran the step past
# its limit twice before any check ran. apt downloads only what is missing from ~/apt-keep or has a newer version.
# Only main saves it (the apt-keep seed); a pull request only restores it, and cannot write a cache that main or
# another pull request reads.
#
# Expects provision-pw.sh to have run (install-deps is the pinned Playwright's own command). Stops at the first error after the sources step.
set -euo pipefail
keep="$HOME/apt-keep"
here="$(cd "$(dirname "$0")" && pwd)"
bash "$here/ci-ubuntu-sources.sh" || true   # kosmos#10658: some 26.04 runners start with no Ubuntu package source
echo "kosmos#10732: kept set restored: ${KEPT_SET:-none}"
mkdir -p "$keep/partial"
before="$(find "$keep" -maxdepth 1 -name '*.deb' | wc -l | tr -d ' ')"
# apt may say "Download is performed unsandboxed as root" because _apt cannot write a folder in the runner's home:
# expected here, and harmless.
printf 'Dir::Cache::Archives "%s/";\n' "$keep" | sudo tee /etc/apt/apt.conf.d/99kosmos-keep >/dev/null
sudo apt-get update -qq
sudo apt-get install -y -qq tmux
"${KOSMOS_PW_RUNTIME_DIR:-$HOME/work/pw-runtime}/node_modules/.bin/playwright" install-deps chromium webkit
sudo apt-get autoclean -qq   # drops kept files that can no longer be downloaded (the seed saves the folder; a pull request does not)
sudo chown -R "$(id -u):$(id -g)" "$keep"   # apt wrote as root and _apt; the cache save runs as the runner
echo "kosmos#10732: $before kept packages before the install, $(find "$keep" -maxdepth 1 -name '*.deb' | wc -l | tr -d ' ') after ($(du -sh "$keep" | cut -f1))"
