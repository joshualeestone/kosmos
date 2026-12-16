#!/bin/bash
# kosmos#10658: tools/ci-ubuntu-sources.sh writes Ubuntu's package source only on a runner that has none, and every
# workflow step that runs apt-get calls it first (and the Linux installer's workflow, whose setup.sh runs it). Runs the real script on made-up /etc folders; no apt, no network, no root.
set -u
HERE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
T="$(mktemp -d "${TMPDIR:-/tmp}/test-ci-ubuntu-sources-10658.XXXXXXXXXX")"; trap 'rm -rf "${T:?}"' EXIT
fails=0
ok() { if [ "$1" = 0 ]; then printf 'ok   %s\n' "$2"; else printf 'FAIL %s\n' "$2"; fails=$((fails + 1)); fi; }
MS='deb [arch=amd64] https://packages.microsoft.com/ubuntu/26.04/prod resolute main'
TOOK='kosmos#11308: took microsoft-prod.list off this runner'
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

# The whole file after its first (comment) line: apt reads a missing field or a missing blank line as a broken source.
FULL='Types: deb
URIs: http://azure.archive.ubuntu.com/ubuntu/
Suites: resolute resolute-updates resolute-backports
Components: main universe restricted multiverse
Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg

Types: deb
URIs: http://security.ubuntu.com/ubuntu/
Suites: resolute-security
Components: main universe restricted multiverse
Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg'
full() { [ "$(sed -n '1p' "$U" | cut -c1-1)" = '#' ] && [ "$(sed 1d "$U")" = "$FULL" ]; }

mk empty; go; [ "$RC" = 0 ] && full; ok $? "an empty ubuntu.sources gets the standard source, checked with Ubuntu's own key"  # pipe-status-ok
case "$OUT" in *'::warning '*kosmos#10658*) ok 0 "and the run says so" ;; *) ok 1 "and the run says so (got: $OUT)" ;; esac
before="$(cat "$U")"; go; [ "$(cat "$U")" = "$before" ] && [ -z "$OUT" ]; ok $? "a second call changes nothing and says nothing"

# On a real runner the folder is root's, so the write goes through sudo: a stub that opens the
# file for the one command it runs.
if [ "$(id -u)" = 0 ]; then echo "skip the write through sudo: run as root, no folder is closed to it"; else
  mk rootowned; mkdir "$T/bin"
  chmod 444 "$U"
  printf '#!/bin/bash\necho "$1" >> "%s/sudo.log"\nchmod 755 "%s"; chmod 644 "%s"; "$@"; rc=$?; chmod 444 "%s"; chmod 555 "%s"; exit $rc\n' "$T" "${U%/*}" "$U" "$U" "${U%/*}" > "$T/bin/sudo"; chmod +x "$T/bin/sudo"; chmod 555 "$R/etc/apt/sources.list.d"
  P="$PATH"; PATH="$T/bin:$PATH"; go; PATH="$P"
  [ "$RC" = 0 ] && full && [ "$(cat "$T/sudo.log" 2>/dev/null)" = "$(printf 'mv\ntee')" ] && [ -f "${U%/*}/microsoft-prod.list.disabled" ]; ok $? "a folder only root may write is written through sudo"
  chmod 755 "$R/etc/apt/sources.list.d"
fi

# kosmos#11308: Microsoft's source, in either form, is taken off; nothing else is.
D() { (cd "$R/etc/apt/sources.list.d" && ls); }
mk msoff; printf 'deb http://archive.ubuntu.com/ubuntu resolute main\n' > "$U"; go
[ "$RC" = 0 ] && [ "$OUT" = "$TOOK" ] && [ "$(D)" = "$(printf 'microsoft-prod.list.disabled\nubuntu.sources')" ]; ok $? "Microsoft's source is taken off, and Ubuntu's stays"
mk msdeb822; rm "$R/etc/apt/sources.list.d/microsoft-prod.list"
printf 'Types: deb\nURIs: https://Packages.Microsoft.com/ubuntu/26.04/prod/\nSuites: resolute\nComponents: main\n' > "$R/etc/apt/sources.list.d/microsoft-prod.sources"; go
[ -f "$R/etc/apt/sources.list.d/microsoft-prod.sources.disabled" ] && [ ! -e "$R/etc/apt/sources.list.d/microsoft-prod.sources" ] && full; ok $? "and in the newer form, on a runner that also needs Ubuntu's written"
mk mixed; rm "$R/etc/apt/sources.list.d/microsoft-prod.list"
printf '%s\ndeb http://archive.ubuntu.com/ubuntu resolute main\n' "$MS" > "$R/etc/apt/sources.list.d/mixed.list"
printf '# %s\ndeb https://example.com/apt stable main\n' "$MS" > "$R/etc/apt/sources.list.d/other.list"; go
[ "$(D)" = "$(printf 'mixed.list\nother.list\nubuntu.sources')" ]; ok $? "a file that names any other source is left alone"
mk othercomment; printf '# deb http://archive.ubuntu.com/ubuntu resolute main\n%s\n' "$MS" > "$R/etc/apt/sources.list.d/microsoft-prod.list"; go
[ "$(D)" = "$(printf 'microsoft-prod.list.disabled\nubuntu.sources')" ]; ok $? "another source that is only a comment does not keep Microsoft's on"

mk gone; rm "$U"; go; has 'Suites: resolute-security'; ok $? "a missing ubuntu.sources is written too"
mk commented; printf '# URIs: http://archive.ubuntu.com/ubuntu/\n' > "$U"; go; has 'Suites: resolute-security'; ok $? "a source that is only a comment counts as none"

same() { go; [ "$RC" = 0 ] && [ "$(cat "$U" 2>/dev/null)" = "$want" ] && [ "$OUT" = "${2-$TOOK}" ]; ok $? "$1"; }
mk mirrors; want="$(printf 'Types: deb\nURIs: mirror+file:/etc/apt/apt-mirrors.txt\nSuites: resolute\nComponents: main')"; printf '%s\n' "$want" > "$U"; same "the hosted image's own mirror list is left alone"
mk plain; want="$(printf 'Types: deb\nURIs: http://archive.ubuntu.com/ubuntu/\nSuites: resolute\nComponents: main')"; printf '%s\n' "$want" > "$U"; same "a normal ubuntu.sources is left alone"
mk legacy; printf 'deb http://archive.ubuntu.com/ubuntu resolute main\n' > "$R/etc/apt/sources.list"; want=""; same "an older sources.list with an Ubuntu line is enough"
mk debian; printf 'ID=debian\nVERSION_CODENAME=trixie\n' > "$R/etc/os-release"; want=""; same "another Linux is left alone" ""
mk notlinux; rm "$R/etc/os-release"; want=""; same "a machine with no os-release (a Mac) is left alone" ""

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
# kosmos#10732: browser-checks and the apt-keep seed update apt inside tools/ci-browser-deps.sh, which calls it first.
D="$HERE/ci-browser-deps.sh"
bad="$(awk '/^[[:space:]]*#/{next} /ci-ubuntu-sources\.sh/{called=1} /apt-get (update|install)/{if(!called) print FNR}' "$D" | tr '\n' ' ')"
[ -z "$bad" ] && grep -q 'apt-get update' "$D"; ok $? "ci-browser-deps.sh calls it before apt${bad:+ (not before line(s) $bad)}"
m=0
for f in "$W"/*.yml; do
  grep -vE '^[[:space:]]*#' "$f" | grep -q 'bash tools/ci-browser-deps\.sh' && m=$((m + 1))
done
[ "$m" -ge 2 ]; ok $? "the workflows that run ci-browser-deps.sh were found ($m: the browser checks and the apt-keep seed)"
a="$(grep -n 'run: bash tools/ci-ubuntu-sources\.sh' "$W/test-linux-setup-4920.yml" | head -1 | cut -d: -f1)"; b="$(grep -n 'name: Execute install/setup.sh' "$W/test-linux-setup-4920.yml" | head -1 | cut -d: -f1)"
[ -n "$a" ] && [ -n "$b" ] && [ "$a" -lt "$b" ]; ok $? "the Linux installer's workflow calls it before setup.sh"  # pipe-status-ok
[ "$n" -ge 3 ]; ok $? "the workflows that use apt directly were found ($n; browser-checks uses it through ci-browser-deps.sh since kosmos#10732)"

[ "$fails" = 0 ] && { echo "PASS test-ci-ubuntu-sources-10658"; exit 0; }
echo "FAIL test-ci-ubuntu-sources-10658: $fails"; exit 1
