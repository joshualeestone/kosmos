#!/bin/bash
# kosmos#10658: tools/ci-ubuntu-sources.sh writes Ubuntu's package source only on a runner that has none, and every CI step
# that updates apt calls it first. Runs the real script on made-up /etc folders; no apt, no network, no root.
set -u
HERE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
T="$(mktemp -d "${TMPDIR:-/tmp}/test-ci-ubuntu-sources-10658.XXXXXXXXXX")"; trap 'rm -rf "${T:?}"' EXIT
fails=0
ok() { if [ "$1" = 0 ]; then printf 'ok   %s\n' "$2"; else printf 'FAIL %s\n' "$2"; fails=$((fails + 1)); fi; }
MS='deb [arch=amd64] https://packages.microsoft.com/ubuntu/26.04/prod resolute main'
# A runner as the failed one was: a comment-only sources.list, the Microsoft source, an empty ubuntu.sources.
mk() {   # $1 name
  R="$T/$1"; mkdir -p "$R/etc/apt/sources.list.d" "$R/usr/share/keyrings"
  printf 'ID=ubuntu\nVERSION_CODENAME=resolute\n' > "$R/etc/os-release"
  printf '# Ubuntu sources have moved to /etc/apt/sources.list.d/ubuntu.sources\n# see http://archive.ubuntu.com/\n' > "$R/etc/apt/sources.list"
  printf '%s\n' "$MS" > "$R/etc/apt/sources.list.d/microsoft-prod.list"
  : > "$R/etc/apt/sources.list.d/ubuntu.sources"
  : > "$R/usr/share/keyrings/ubuntu-archive-keyring.gpg"
  U="$R/etc/apt/sources.list.d/ubuntu.sources"
}
go() { OUT="$(KOSMOS_CI_ROOT="$R" /bin/bash "$HERE/ci-ubuntu-sources.sh" 2>&1)"; RC=$?; }
has() { grep -qxF "$1" "$U"; }

mk empty; go
[ "$RC" = 0 ] && has 'URIs: http://azure.archive.ubuntu.com/ubuntu/' && has 'Suites: resolute resolute-updates resolute-backports' && has 'Suites: resolute-security' \
  && [ "$(grep -cxF 'Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg' "$U")" = 2 ]; ok $? "an empty ubuntu.sources gets the standard source, checked with Ubuntu's own key"
case "$OUT" in *'::warning '*kosmos#10658*) ok 0 "and the run says so" ;; *) ok 1 "and the run says so (got: $OUT)" ;; esac
before="$(cat "$U")"; go; [ "$(cat "$U")" = "$before" ] && [ -z "$OUT" ]; ok $? "a second call changes nothing and says nothing"

mk gone; rm "$U"; go; has 'Suites: resolute-security'; ok $? "a missing ubuntu.sources is written too"
mk commented; printf '# URIs: http://archive.ubuntu.com/ubuntu/\n' > "$U"; go; has 'Suites: resolute-security'; ok $? "a source that is only a comment counts as none"

same() { go; [ "$RC" = 0 ] && [ "$(cat "$U" 2>/dev/null)" = "$want" ] && [ -z "$OUT" ]; ok $? "$1"; }
mk mirrors; want="$(printf 'Types: deb\nURIs: mirror+file:/etc/apt/apt-mirrors.txt\nSuites: resolute\nComponents: main')"; printf '%s\n' "$want" > "$U"; same "the hosted image's own mirror list is left alone"
mk plain; want="$(printf 'Types: deb\nURIs: http://archive.ubuntu.com/ubuntu/\nSuites: resolute\nComponents: main')"; printf '%s\n' "$want" > "$U"; same "a normal ubuntu.sources is left alone"
mk legacy; printf 'deb http://archive.ubuntu.com/ubuntu resolute main\n' > "$R/etc/apt/sources.list"; want=""; same "an older sources.list with an Ubuntu line is enough"
mk debian; printf 'ID=debian\nVERSION_CODENAME=trixie\n' > "$R/etc/os-release"; want=""; same "another Linux is left alone"
mk notlinux; rm "$R/etc/os-release"; want=""; same "a machine with no os-release (a Mac) is left alone"

mk nokey; rm "$R/usr/share/keyrings/ubuntu-archive-keyring.gpg"; go
[ "$RC" = 0 ] && [ ! -s "$U" ] && case "$OUT" in *'not writing it'*) true ;; *) false ;; esac; ok $? "with no key to check it, nothing is written, and it says so"
mk oddname; printf 'ID=ubuntu\nVERSION_CODENAME="x y"\n' > "$R/etc/os-release"; go; [ "$RC" = 0 ] && [ ! -s "$U" ]; ok $? "a release name that is not one word is never written"

# Every workflow that updates apt calls the script before its first update, in the same step.
W="$HERE/../.github/workflows"; n=0
for f in "$W"/*.yml; do
  grep -vE '^[[:space:]]*#' "$f" | grep -q 'apt-get update' || continue
  n=$((n + 1))
  bad="$(awk '/^ *- (name|uses|run|id|if):/{called=0} /^[[:space:]]*#/{next} /bash tools\/ci-ubuntu-sources\.sh/{called=1} /apt-get (update|install)/{if(!called) print FNR}' "$f" | tr '\n' ' ')"
  [ -z "$bad" ]; ok $? "$(basename "$f") calls it before apt${bad:+ (not before line(s) $bad)}"
done
[ "$n" -ge 4 ]; ok $? "the workflows that use apt were found ($n)"

[ "$fails" = 0 ] && { echo "PASS test-ci-ubuntu-sources-10658"; exit 0; }
echo "FAIL test-ci-ubuntu-sources-10658: $fails"; exit 1
