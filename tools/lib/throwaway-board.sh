# throwaway-board.sh - kosmos#9929: the FULLY SANDBOXED throwaway board a release gate boots from a pointer's own
# tarball. Moved out of tools/plus-signin-auto.sh (kosmos#9018), unchanged, so the first Kosmos+ sign-in gate and the
# board-renders gate (tools/board-render-auto.sh) boot the same board the same way. Sourced, never run.
#
# The caller defines say() and die() (die exits 2), and sets:
#   SHA      the pointer's sha256          ART      its artifact file name
#   TARBALL  a local tarball, or empty     BASE_URL where ART is downloaded from when TARBALL is empty
#   PORT     the port to boot on           V        the pointer's version (only for the "up" line)
#   KEEP     1 leaves the work folder      TB_LABEL the work folder's and tmux socket's prefix (e.g. kplusgate)
#   TB_UP_S  seconds to wait for the board
#
# tb_init        makes the work folder (sets WORK, SOCK, TMUX_REAL; BOARD_PID empty). Call it, then set the EXIT trap.
# tb_fetch       copies or downloads the tarball, checks its sha256 against SHA, unpacks it into $WORK/tree.
# tb_boot        boots the board (sets D, BOARD_PID, TB_UP = its x-kosmos-board identity) and checks the port is its.
#                First it links the agents' store to the board's (kosmos#11140), and dies if something else is there.
# tb_stop        stops the board, anything else still running from $WORK, and its tmux server.
# tb_remove      removes the work folder (or says it was kept).
# tb_url         prints the board's address.

tb_init() {
  WORK="$(mktemp -d "${TMPDIR:-/tmp}/${TB_LABEL}.XXXXXX")" || die "could not make a work folder"
  # Canonical, because the sweep below matches it against command lines, and the board's children name their paths
  # from node's realpath'd __dirname: on a Mac TMPDIR is /var/folders/.../T/ (a symlinked /var and a trailing slash),
  # so the raw mktemp answer matched none of them.
  local canon
  canon="$(cd "$WORK" && pwd -P)" || { rm -rf "${WORK:?}"; die "could not resolve the work folder"; }
  WORK="$canon"
  SOCK="${TB_LABEL}-$$"
  TMUX_REAL="$(command -v tmux || echo /usr/bin/false)"
  BOARD_PID=""
}

# A backstop for anything still running from inside $WORK (a fresh mktemp folder) once the board is stopped: stop
# every process whose command line names $WORK, then check none is left. Matching the unique work folder, never a
# program name, is what keeps this from reaching any other process on the machine.
tb_under_work() { ps -axo pid=,command= | while read -r p c; do case "$c" in *"$WORK/"*) [ "$p" != "$$" ] && echo "$p" ;; esac; done; }

tb_stop() {
  if [ -n "$BOARD_PID" ]; then
    kill "$BOARD_PID" 2>/dev/null
    for _ in 1 2 3 4 5 6 7 8 9 10; do kill -0 "$BOARD_PID" 2>/dev/null || break; sleep 1; done
    kill -9 "$BOARD_PID" 2>/dev/null; wait "$BOARD_PID" 2>/dev/null
  fi
  [ -n "${WORK:-}" ] || return 0
  for p in $(tb_under_work); do kill "$p" 2>/dev/null; done
  for _ in 1 2 3 4 5; do [ -z "$(tb_under_work)" ] && break; sleep 1; done
  for p in $(tb_under_work); do kill -9 "$p" 2>/dev/null; done
  [ -z "$(tb_under_work)" ] || say "WARNING: processes from $WORK are still running: $(tb_under_work | tr '\n' ' ')"
  "$TMUX_REAL" -L "$SOCK" kill-server >/dev/null 2>&1 || true
}

tb_remove() {
  [ -n "${WORK:-}" ] || return 0
  if [ "$KEEP" = 1 ]; then say "kept the work folder $WORK"; else rm -rf "${WORK:?}"; fi
}

tb_fetch() {
  local t="$WORK/k.tar.gz" got
  if [ -n "$TARBALL" ]; then cp "$TARBALL" "$t" || die "cannot read $TARBALL"
  else curl -fsSL --max-time 600 "$BASE_URL/$ART" -o "$t" || die "could not download $BASE_URL/$ART"; fi
  got="$(shasum -a 256 < "$t" | cut -d' ' -f1)"
  [ "$got" = "$SHA" ] || die "the tarball's sha256 is $got, not the pointer's $SHA: refused, nothing was booted"
  mkdir -p "$WORK/tree" && tar -xzf "$t" -C "$WORK/tree" || die "could not unpack the tarball"
  [ -x "$WORK/tree/runtime/bin/node" ] && [ -f "$WORK/tree/app/server.js" ] || die "the tarball has no runtime/bin/node and app/server.js"
}

# The fully sandboxed throwaway board (every AGENT_WORKFORCE_* data root and HOME in the work folder, tmux on its own
# socket): it cannot read or type into the fleet's terminals or arm launchd, and it writes no board.token.
# Auto-update is switched off BEFORE it first starts (no file means on). The agents' own browser is switched off too:
# a board fetches it at start (about 100 MB, engine/agentbrowser.js), and its download outlived a stopped board and
# wrote into a removed work folder (measured, 0.8.21 run).
tb_boot() {
  D="$WORK/data"; mkdir -p "$D/Kosmos" "$WORK/tmp" "$WORK/runners" "$WORK/home" "$WORK/awhome" "$WORK/launch" "$WORK/workers" "$WORK/projects"
  printf '{"on":false}\n' > "$D/Kosmos/autoupdate.json"
  # kosmos#11140: one store for the board and its agents. The board's store is $D/Kosmos (AGENT_WORKFORCE_DATA), but
  # an agent made on it writes its sender token under its own HOME ($WORK/awhome/Library/Application Support/Kosmos),
  # where the board never reads, so the board could prove no agent token and refused every agent-token verb. On a
  # real install the two are one folder; a link makes them one here. Kept if tb_boot runs again on the same WORK.
  # Anything else already at that path (put there by a caller before the first boot) is refused rather than replaced.
  local aw_store="$WORK/awhome/Library/Application Support/Kosmos"
  if [ -L "$aw_store" ]; then
    # The folders are compared, not the link's text: a link to the same folder spelled another way is ours.
    [ "$(cd "$aw_store" 2>/dev/null && pwd -P)" = "$(cd "$D/Kosmos" && pwd -P)" ] \
      || die "$aw_store links somewhere other than the board's store $D/Kosmos: refused"
  elif [ -e "$aw_store" ]; then
    die "$aw_store already exists and is not a link to the board's store $D/Kosmos: refused"
  else
    mkdir -p "$WORK/awhome/Library/Application Support" && ln -s "$D/Kosmos" "$aw_store" \
      || die "could not link $aw_store to the board's store"
  fi
  printf '#!/bin/sh\nexec "%s" -L "%s" "$@"\n' "$TMUX_REAL" "$SOCK" > "$WORK/tmux"; chmod +x "$WORK/tmux"
  ( cd "$WORK/tree/app" && exec env -i HOME="$WORK/home" PATH=/usr/bin:/bin:/usr/sbin:/sbin LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 \
      AGENT_WORKFORCE_DATA="$D" AGENT_WORKFORCE_HOME="$WORK/awhome" AGENT_WORKFORCE_LAUNCH="$WORK/launch" \
      AGENT_WORKFORCE_WORKERS="$WORK/workers" AGENT_WORKFORCE_PROJECTS="$WORK/projects" AGENT_WORKFORCE_TMUX_BIN="$WORK/tmux" \
      AGENT_WORKFORCE_RUNNERS_DIR="$WORK/runners" KOSMOS_AGENT_BROWSER=off TMPDIR="$WORK/tmp/" PORT="$PORT" "$WORK/tree/runtime/bin/node" server.js ) > "$WORK/board.log" 2>&1 &
  BOARD_PID=$!
  local up_s="${TB_UP_S:-90}" i=0 listener
  TB_UP=""
  while [ "$i" -lt "$up_s" ]; do
    i=$((i + 1))
    kill -0 "$BOARD_PID" 2>/dev/null || break
    TB_UP="$(curl -s -o /dev/null -D - --max-time 2 "http://127.0.0.1:$PORT/" 2>/dev/null | tr -d '\r' | sed -n 's/^[Xx]-[Kk]osmos-[Bb]oard: //p' | head -1)"
    [ -n "$TB_UP" ] && break
    sleep 1
  done
  [ -n "$TB_UP" ] || { tail -5 "$WORK/board.log" | sed 's/^/  board: /'; die "the throwaway board did not come up on port $PORT"; }
  # The answer must be from the board this run booted, not another that took the port first.
  listener="$(lsof -nP -iTCP:"$PORT" -sTCP:LISTEN -t 2>/dev/null | tr '\n' ' ')"
  if [ "$listener" != "$BOARD_PID " ]; then
    # #9018 round 8: the board plus another listener (IPv6 under another pid, say) is not "not the board".
    case " $listener" in
      *" $BOARD_PID "*) die "port $PORT is answered by the throwaway board (pid $BOARD_PID) and also by pid(s) $(printf '%s' "$listener" | tr ' ' '\n' | grep -vx "$BOARD_PID" | tr '\n' ' '): refused, since a request might reach the other" ;;
      *) die "port $PORT is answered by pid(s) ${listener:-none}, not the throwaway board (pid $BOARD_PID): refused" ;;
    esac
  fi
  say "throwaway board up on :$PORT as $TB_UP (from the pointer's $V tarball, sha256 ${SHA:0:12})"
}

tb_url() { printf 'http://127.0.0.1:%s/' "$PORT"; }
