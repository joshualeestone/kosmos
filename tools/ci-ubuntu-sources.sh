#!/bin/bash
# kosmos#10658: some hosted Ubuntu 26.04 runners start with an EMPTY /etc/apt/sources.list.d/ubuntu.sources (image
# 20261207.23; PR #10712's run 48697440119: 0 bytes, written as the machine started). apt-get update then succeeds, since
# the Microsoft source still answers, but no Ubuntu package can be installed: "Package 'zsh' has no installation
# candidate", three times, and the job is red before any test.
#
# Run before the first apt-get update of a CI step. If no Ubuntu source is configured at all, it writes the standard one
# for this release (Ubuntu's own archive, and its signing key already on the image, so apt still checks every index). If
# one is, it changes nothing. Suites and components are the ones a healthy runner's own file names. It never fails the
# step: when it cannot help, the install after it says what is wrong.
#
# It also takes Microsoft's package source off the runner (kosmos#11308). CI installs nothing from it, and apt-get update fails
# when any listed source refuses it: one 403 from there stopped the browser checks before any ran. Only a file that names
# nothing but packages.microsoft.com is renamed, to an ending apt does not read.
#
# Only for the hosted amd64 runners. For the test: KOSMOS_CI_ROOT is put before every path read or written.
set -u
root="${KOSMOS_CI_ROOT:-}"
apt="$root/etc/apt"; key=/usr/share/keyrings/ubuntu-archive-keyring.gpg
osr() { sed -n "s/^$1=//p" "$root/etc/os-release" 2>/dev/null | tr -d '"' | head -1; }

[ "$(osr ID)" = ubuntu ] || exit 0
for f in "$apt"/sources.list.d/*.list "$apt"/sources.list.d/*.sources; do
  [ -f "$f" ] || continue
  hosts="$(sed -E '/^[[:space:]]*#/d' "$f" 2>/dev/null | tr '[:upper:]' '[:lower:]' | grep -oE '[a-z+]+:/+[^/[:space:]]+' | sed -E 's|^[a-z+]+:/+||' | sort -u)"
  [ "$hosts" = packages.microsoft.com ] || continue
  if [ -w "$apt/sources.list.d" ]; then mv -f "$f" "$f.disabled"; else sudo mv -f "$f" "$f.disabled"; fi \
    && echo "kosmos#11308: took ${f##*/} off this runner" || echo "kosmos#11308: $f could not be taken off this runner"
done
# A source is a line that is not a comment and names an Ubuntu archive host, or the hosted image's own mirror list.
if grep -hvE '^[[:space:]]*#' "$apt/sources.list" "$apt"/sources.list.d/*.list "$apt"/sources.list.d/*.sources 2>/dev/null \
    | grep -E '(^|[/.])ubuntu\.com|apt-mirrors' >/dev/null; then
  exit 0
fi
code="$(osr VERSION_CODENAME)"
case "$code" in ''|*[!a-z]*) echo "kosmos#10658: no Ubuntu package source here, and no release name to write one for"; exit 0 ;; esac
[ -f "$root$key" ] || { echo "kosmos#10658: no Ubuntu package source here, and no $key to check one with; not writing it"; exit 0; }

body="# written by tools/ci-ubuntu-sources.sh (kosmos#10658): this runner started with no Ubuntu source
Types: deb
URIs: http://azure.archive.ubuntu.com/ubuntu/
Suites: $code $code-updates $code-backports
Components: main universe restricted multiverse
Signed-By: $key

Types: deb
URIs: http://security.ubuntu.com/ubuntu/
Suites: $code-security
Components: main universe restricted multiverse
Signed-By: $key"
out="$apt/sources.list.d/ubuntu.sources"
if [ -w "$apt/sources.list.d" ]; then printf '%s\n' "$body" > "$out"; else printf '%s\n' "$body" | sudo tee "$out" >/dev/null; fi \
  || { echo "kosmos#10658: no Ubuntu package source here, and $out could not be written"; exit 0; }
echo "::warning title=Ubuntu package source::this runner started with no Ubuntu package source, so the standard one was written for this run (kosmos#10658)"
exit 0
