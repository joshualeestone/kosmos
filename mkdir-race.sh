#!/usr/bin/env bash
# WHY: a bare mkdir is used as a lock because exactly one of several simultaneous mkdirs of one name is supposed to
# succeed. On some images the command does not keep that promise. Run this on an image before trusting one there.
#
#   bash mkdir-race.sh [rounds]        (default 600)
#
# Eight processes try to make one name at the same moment, `rounds` times, by each of four means. The number printed is
# the rounds that did NOT have exactly one winner: 0 is what a lock needs. noclobber, ln and perl are the controls: if
# one of those is not 0 as well, the harness or the disk is at fault, not mkdir.
set -u
D=""
stop() { : > "${D:-/nonexistent}/stop" 2>/dev/null; wait 2>/dev/null; [ -n "$D" ] && rm -rf "${D:?}"; }
trap 'stop; exit 130' INT TERM HUP
rounds="${1:-600}"
[ -r /etc/os-release ] && sed -n 's/^PRETTY_NAME=/image: /p' /etc/os-release
echo "mkdir: $(mkdir --version 2>/dev/null | head -1 || true) at $(command -v mkdir)"
for kind in mkdir noclobber ln perl; do
  D="$(mktemp -d)" || exit 1
  bad=0; r=0
  while [ "$r" -lt "$rounds" ]; do
    r=$((r + 1))
    for p in 1 2 3 4 5 6 7 8; do
      (
        : > "$D/ready$r.$p"
        while [ ! -e "$D/go$r" ]; do [ -e "$D/stop" ] && exit 1; done
        case "$kind" in
          mkdir) mkdir "$D/l$r" 2>/dev/null ;;
          noclobber) set -C; : > "$D/l$r" ;;
          ln) ln -s "$p" "$D/l$r" 2>/dev/null ;;
          perl) perl -e 'exit(mkdir($ARGV[0]) ? 0 : 1)' "$D/l$r" 2>/dev/null ;;
        esac && : > "$D/won$r.$p"
      ) 2>/dev/null &
    done
    # All eight at the line before the start, or a slow machine runs them one after another and a false 0 comes back.
    while [ ! -e "$D/ready$r.1" ] || [ ! -e "$D/ready$r.2" ] || [ ! -e "$D/ready$r.3" ] || [ ! -e "$D/ready$r.4" ] \
      || [ ! -e "$D/ready$r.5" ] || [ ! -e "$D/ready$r.6" ] || [ ! -e "$D/ready$r.7" ] || [ ! -e "$D/ready$r.8" ]; do sleep 0.01; done
    : > "$D/go$r"
    wait
    n=$(find "$D" -maxdepth 1 -name "won$r.*" | wc -l | tr -d ' ')
    [ "$n" = 1 ] || bad=$((bad + 1))
  done
  echo "$kind: $bad of $rounds rounds without exactly one winner"
  rm -rf "${D:?}"
done
