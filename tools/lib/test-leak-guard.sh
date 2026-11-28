# shellcheck shell=bash
# test-leak-guard.sh (kosmos#4273): what a test suite leaves behind, checked by
# tools/run-tests.sh (leak_guard_after_suite) after the suite and before its per-run
# temp root is removed.
#
# THREE KINDS OF LEAK, measured 2026-09-27 on Agent1s:
#   1. A LAUNCHD JOB. A test bootstrapped `com.kosmos.agent.josh` from a plist in a
#      temp dir and never booted it out; after the dir was gone it respawned 8,096
#      times with exit 1 until a person noticed.
#   2. A PROCESS. A server or helper started by a test outlives it.
#   3. TEMP ENTRIES. $TMPDIR held 128,442 entries, 9,325 of them from the last day.
#
# EACH CHECK IS SCOPED TO THIS RUN'S TEMP ROOT, so a suite running beside another
# one (another checkout, another agent) never blames the other's leftovers or kills
# the other's processes: a job whose plist lives under THIS root, an ORPHANED
# process whose command line names THIS root, an entry INSIDE it.
#
# ⚠️ WHAT IT DOES NOT SEE: a job or process that never touched the run's temp root
# (a load generator started with no fixture path, a job bootstrapped from a plist
# outside it), a job loaded before the run and re-pointed by a test, unless it is a
# `com.kosmos.*` job, a process that names the root only in its ENVIRONMENT (macOS ps cannot
# read it), a leaked process still parented by something alive, and anything
# a test file makes when it is run directly, outside run-tests.sh
# (test-support/tmpscope.js is the fix for that one). An INTERRUPTED run
# (Ctrl-C, a timeout) never reaches leak_guard_after_suite: run-tests.sh's exit
# trap runs only the launchd check then, and no process or temp check.
#
# A NEW TEMP PREFIX WITH NO SEPARATOR before its random part (`fixtureAbC123`; none today) is
# recognised only when that part mixes letters with digits or cases, so about 1 run in
# 90 keeps it and reports a new family. Give such a prefix a separator, or allowlist it
# as a glob (`fixture*`), as `aoc-state.*.polls` is for a random part mid-name.
# Only a 6- or 10-character random tail is recognised (node's mkdtemp, macOS mktemp's
# default): a `mktemp` template with 8 X's (13 sites use one, all cleaned up today) would
# report a new family every run if it ever leaked. Use 6 or 10.
#
# The check functions print what they found to stdout and return 1 when they found
# something, 0 when clean. They never exit, and never fail on a missing tool.

# Every loaded launchd label for this user, one per line, sorted.
leak_labels_snapshot() {
  launchctl list 2>/dev/null | awk 'NR > 1 && NF >= 3 { print $3 }' | LC_ALL=C sort -u
}

# leak_plist_path <uid> <label>: the plist path launchd holds for a job, or nothing.
leak_plist_path() {
  launchctl print "gui/$1/$2" 2>/dev/null | awk -F' = ' '/^[[:space:]]+path = / { print $2; exit }'
}

# leak_launchd_check <before-file> <root>: a label whose plist lives under <root> is this
# run's leak. It is booted out (it would otherwise respawn against a directory about to be
# removed) and printed. Judged: every label loaded since <before-file>, AND every
# `com.kosmos.*` label that was already loaded, because a test driving the engine's
# reinstall path can REPLACE the operator's own job (`com.kosmos.agent.josh`, the
# 8,096-respawn label) with one whose plist is under <root>, and a new-labels-only check
# never looks at it. <root> is unique to this run, so a plist under it is never someone
# else's.
# The path is parsed from `launchctl print` (a `path = ...` line, measured on macOS 26.7);
# tools/test-test-leak-guard-4273.sh checks that parse against this Mac's real jobs.
# launchd records a plist's RESOLVED path, and on macOS the temp root is reached
# through the /var -> /private/var symlink, so both spellings of the root are matched.
leak_launchd_check() {
  local before="$1" root="${2%/}" real uid label plist found=0
  [ -n "$root" ] && [ -f "$before" ] || return 0
  real=$(cd "$root" 2>/dev/null && pwd -P) || real="$root"
  uid=$(id -u)
  local kind now
  now=$(leak_labels_snapshot)
  while IFS=$'\t' read -r kind label; do
    [ -n "$label" ] || continue
    plist=$(leak_plist_path "$uid" "$label")
    # An unread path cannot be scoped, so it is not judged; but for a NEW job it is SAID,
    # so a change in launchctl's output shows up as notes instead of a silent clean pass.
    # macOS's own come-and-go jobs (Spotlight's `com.apple.mdworker.shared.*` have no plist)
    # are left out: two appeared in one full run, and a note on every run gets ignored.
    if [ -z "$plist" ]; then
      case "$kind:$label" in new:com.apple.*|old:*) ;; *) echo "note: new launchd job $label: no plist path read, not checked" ;; esac
      continue
    fi
    case "$plist" in
      "$root"/*|"$real"/*)
        launchctl bootout "gui/$uid/$label" >/dev/null 2>&1 || true
        if [ "$kind" = new ]; then echo "launchd job $label (plist $plist): booted out"
        else echo "launchd job $label (plist $plist): booted out; it was loaded before the run and a test REPLACED it, so the job it replaced is gone: reinstall it"; fi
        found=1 ;;
    esac
  done < <(printf '%s\n' "$now" | LC_ALL=C comm -13 "$before" - | awk '{ print "new\t" $0 }'
           printf '%s\n' "$now" | LC_ALL=C comm -12 "$before" - | awk '/^com\.kosmos\./ { print "old\t" $0 }')
  return "$found"
}

# leak_names_root <text> <root> <real>: whether <text> (a command line) names the root by its exact path, followed by
# "/", "=", a space or the end (so kt123 never matches kt1234), in its given or its pwd -P form. The one matcher for
# leak_process_check and leak_process_stop_root (kosmos#8890 review 1: two copies could drift).
leak_names_root() {
  local root="$2" real="$3"
  case "$1" in *"$root/"*|*"$real/"*|*"=$root "*|*"=$real "*|*"=$root"|*"=$real"|*" $root "*|*" $real "*|*" $root"|*" $real") return 0 ;; esac
  return 1
}

# kosmos#9117: leak_root_lines <snapshot> <root> <real>: only the snapshot's lines that contain <root> or <real>
# anywhere. Every pattern in leak_names_root contains one of the two, so no other line can match it; dropping them in
# one awk pass first spares the per-line bash loops below about 10 ms a line (1,139 processes took 11 s a scan on
# 11-26), and leak_names_root stays the judge of each line that is left, so exactness (#6698) is unchanged. The two
# paths go through the environment, not -v, which would read a backslash in a path as an escape.
leak_root_lines() {
  LEAK_ROOT_A="$2" LEAK_ROOT_B="$3" awk 'index($0, ENVIRON["LEAK_ROOT_A"]) || index($0, ENVIRON["LEAK_ROOT_B"])' <<< "$1"
}

# leak_process_check <root>: an ORPHANED process (parent pid 1: whatever started it
# has exited) whose command line names <root> outlived the suite. It
# is sent TERM, then KILL if it is still there, and printed. Orphaned only: a process
# something alive still owns (an operator's `tail -f` on a log in the root, another
# suite's child) is never touched.
leak_process_check() {
  local root="${1%/}" real found=0 line pid ppid cmd snap
  [ -n "$root" ] || return 0
  # kosmos#9278: Git Bash's ps cannot list Windows processes; the Windows twin reads them (below).
  if leak_on_windows; then leak_process_check_win "$root"; return $?; fi
  real=$(cd "$root" 2>/dev/null && pwd -P) || real="$root"
  # Snapshot FIRST, filter after (a `ps | grep root` pipeline lists the grep itself).
  # -A: EVERY process. Without it ps lists only processes with a controlling terminal,
  # and an orphaned daemon has none, so the leaks this exists for were invisible
  # (measured). -ww stops long command lines being cut. The ENVIRONMENT is not
  # readable: `ps -E` shows none on macOS 26.7, even for this user's own processes
  # (measured), so a child that names the root only in its TMPDIR is not seen.
  # A process is judged only if it is still orphaned and naming the root a second after the
  # first look: the last test file may have signalled a child it did not wait for, and
  # that child's own graceful shutdown is not a leak.
  local cands="" pass
  for pass in 1 2; do
    [ "$pass" -eq 2 ] && { [ -n "$cands" ] || break; sleep 1; }
    snap=$(ps -Awwo pid=,ppid=,command= 2>/dev/null)
    while IFS= read -r line; do
      # `read`, not `set -- $line`: the latter would also glob-expand a `*` in a command.
      read -r pid ppid cmd <<< "$line"
      case "$pid$ppid" in ''|*[!0-9]*) continue ;; esac
      [ "$ppid" = "1" ] || continue
      leak_names_root "$line" "$root" "$real" || continue
      if [ "$pass" -eq 1 ]; then cands="$cands $pid "; continue; fi
      case "$cands" in *" $pid "*) ;; *) continue ;; esac
      kill -TERM "$pid" 2>/dev/null || continue
      echo "process $pid: ${cmd%% *}"
      found=1
    done < <(leak_root_lines "$snap" "$root" "$real")   # kosmos#9117
  done
  if [ "$found" -eq 1 ]; then
    # Three seconds for a load-starved process to finish its own cleanup, then KILL.
    sleep 3
    snap=$(ps -Awwo pid=,ppid=,command= 2>/dev/null)
    while IFS= read -r line; do
      read -r pid ppid cmd <<< "$line"
      [ "$ppid" = "1" ] || continue
      leak_names_root "$line" "$root" "$real" && { kill -KILL "$pid" 2>/dev/null || true; }
    done < <(leak_root_lines "$snap" "$root" "$real")   # kosmos#9117
  fi
  return "$found"
}

# kosmos#8890: leak_process_stop_root <root>: at the END of a run (its exit trap, so also when it is stopped), stop the
# processes this run left that name THIS run's root. leak_process_check above runs only after a suite that finished;
# a run stopped part way never reaches it, and its test stub servers then outlive the folder they were started from,
# re-parented to init and holding their ports (six on one night, 11-22). Which processes: those whose command line
# names the root (leak_names_root: by exact path, never by a name, since other agents run on this Mac as the same user,
# #6698) AND that are this run's own, either orphaned (parent pid 1) or descended from this shell. A process something
# else alive owns (an operator's `tail -f` on a log in the root, another agent's `ls` of it) is never touched (review
# 1). TERM, a grace of up to 3 s that ends once they are gone, then KILL only a pid that is still one we stopped AND
# still names the root. Never this shell. One line per process; silent when there was nothing. Always returns 0: an
# exit trap must not fail on it.
leak_process_stop_root() {
  local root="${1%/}" real line pid ppid cmd snap stopped=" " n=0 i left mine
  [ -n "$root" ] || return 0
  # kosmos#9278: Git Bash's ps cannot list Windows processes; the Windows twin reads them (below).
  if leak_on_windows; then leak_process_stop_root_win "$root"; return $?; fi
  real=$(cd "$root" 2>/dev/null && pwd -P) || real="$root"
  # Snapshot FIRST, filter after (a `ps | grep` pipeline would list the grep).
  snap=$(ps -Awwo pid=,ppid=,command= 2>/dev/null) || return 0
  # This shell's descendants, from the same snapshot, in one awk pass (a shell loop per pass over every process on a
  # busy Mac took over a minute in an exit trap; measured).
  mine=" $(printf '%s\n' "$snap" | awk -v me="$$" '
    $1 ~ /^[0-9]+$/ && $2 ~ /^[0-9]+$/ { par[$1] = $2 }
    END {
      in_[me] = 1
      do { grew = 0; for (p in par) if (!(p in in_) && (par[p] in in_)) { in_[p] = 1; grew = 1 } } while (grew)
      for (p in in_) printf "%s ", p
    }') "
  # Whether a pid, read again right now, is still this run's own and still names the root (review 2: a pid that died
  # since the snapshot and was reused by another agent's process must not be signalled on its old command line).
  _lpsr_still() {
    local now pp cm
    now=$(ps -ww -o ppid=,command= -p "$1" 2>/dev/null) || return 1
    read -r pp cm <<< "$now"
    case "$pp" in ''|*[!0-9]*) return 1 ;; esac
    # Review 3: by its parent NOW (launchd, or one of this run's), never by the pid having been ours in the snapshot,
    # so a pid reused since cannot pass on its old membership.
    [ "$pp" = "1" ] || case "$mine" in *" $pp "*) ;; *) return 1 ;; esac
    leak_names_root "$cm" "$root" "$real"
  }
  while IFS= read -r line; do
    read -r pid ppid cmd <<< "$line"
    case "$pid$ppid" in ''|*[!0-9]*) continue ;; esac
    [ "$pid" = "$$" ] && continue
    [ "$pid" = "${BASHPID:-$$}" ] && continue
    [ "$ppid" = "1" ] || case "$mine" in *" $pid "*) ;; *) continue ;; esac
    leak_names_root "$cmd" "$root" "$real" || continue
    _lpsr_still "$pid" || continue
    kill -TERM "$pid" 2>/dev/null || continue
    stopped="$stopped$pid "
    n=$((n + 1))
    echo "run-tests: stopped process $pid this run left running: ${cmd%% *} (#8890)" 2>/dev/null || true
  done < <(leak_root_lines "$snap" "$root" "$real")   # kosmos#9117
  [ "$n" -gt 0 ] || { unset -f _lpsr_still; return 0; }
  # The grace: up to about 3 s, ended once none of them is left. Each look asks ps about the stopped pids only (review
  # 2: a look over every process took 0.14 s on an idle Mac).
  for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do
    left=0
    for pid in $stopped; do _lpsr_still "$pid" && { left=1; break; }; done
    [ "$left" -eq 1 ] || { unset -f _lpsr_still; return 0; }
    sleep 0.2
  done
  # KILL only a pid that is still this run's own AND still names the root, read again just before.
  for pid in $stopped; do
    _lpsr_still "$pid" && kill -KILL "$pid" 2>/dev/null && { echo "run-tests: KILLed process $pid, which outlived its TERM (#8890)" 2>/dev/null || true; }
  done
  unset -f _lpsr_still
  return 0
}

# --- kosmos#9278 step 3: the two process checks above, on Windows (Git Bash) ----------------------------------------
# Git Bash's ps cannot list Windows processes, so on Windows both read one Windows snapshot (Get-CimInstance: pid,
# parent pid, age, start ticks, command line; the query is tools/run-tests.sh rt_wd_snap_win's, and
# tools.run-tests-winleak-9278 fails if the two differ) joined with Git Bash's own /proc (msys pid, msys parent,
# Windows pid). Measured on GitHub's Windows runner (runs 46196896505 and 46199286902):
#  - a native command line spells the root C:/Users/RUNNER~1/... (Git Bash's argv) or C:\Users\RUNNER~1\... (node's
#    own paths), and the long name (runneradmin) is what pwd -P gives; so leak_names_root_win takes each spelling,
#    case-blind;
#  - an msys parent of 1 does NOT mean "orphaned": it means the parent is not a Git Bash process, so a Git Bash process
#    a live Windows program started (another agent's shell, a terminal) has it too, as does this run's own shell;
#  - a Git Bash process that runs a program keeps a bash.exe "stub" as its Windows parent, not in /proc. The stub's own
#    parent is what tells: gone from the snapshot for an orphan, alive (an msys shell, or a live Windows program) for a
#    process something still owns;
#  - a process node spawned (detached) is not in /proc; its Windows parent is gone from the snapshot, or is a newer
#    process holding a reused pid (started after it);
#  - taskkill //F stops each of them (rc 0); rc 128 is a pid that is not there. A native process has no TERM to
#    answer, so a Windows stop is taskkill //F at once, with no grace.
# What it does not see, beyond the Mac's list: a process that names the root in another spelling (none measured); an
# orphan whose stub is not a single bash (an sh.exe, nohup or env stub, or two stubs in a row, reads as its live owner:
# a missed leak, never a wrong stop; only the single bash stub was measured); and everything when the snapshot comes back empty (powershell missing or stuck), which each check then
# says. Each snapshot is cut at 20 s, so a stuck one holds an exit trap that long per look; a stopped run's exit trap
# takes up to four looks (two for its own node --test, two for its leftovers), so up to about 80 s, against about 2.5 s
# each when WMI answers. A capper that KILLs the run sooner cuts that clean-up short, as it would the Mac's. Also not
# seen: a root after a : (the msys PATH form), since a : before /tmp/... is also a drive letter (C:/tmp/... is
# another folder), or after a ( .
leak_on_windows() { case "$(uname -s 2>/dev/null)" in MINGW*|MSYS*|CYGWIN*) return 0 ;; esac; return 1; }

# leak_win_root_forms <root>: each spelling of <root> a Windows command line can carry, lower case, one per line:
# as given, pwd -P, and cygpath's mixed (C:/...) and Windows (C:\...) forms, as given and long (-l), and the DOS 8.3
# form (-d) with either separator. No trailing slash.
leak_win_root_forms() {
  local root="${1%/}" real f
  [ -n "$root" ] || return 0
  real=$(cd "$root" 2>/dev/null && pwd -P) || real="$root"
  {
    printf '%s\n' "$root" "$real"
    if command -v cygpath >/dev/null 2>&1; then
      for f in "$root" "$real"; do
        cygpath -m "$f" 2>/dev/null; cygpath -w "$f" 2>/dev/null; cygpath -m -l "$f" 2>/dev/null; cygpath -w -l "$f" 2>/dev/null
        cygpath -d "$f" 2>/dev/null; cygpath -d "$f" 2>/dev/null | tr '\\' /
      done
    fi
  } | tr -d '\r' | awk 'NF { sub(/[\/\\]+$/, ""); print tolower($0) }' | awk '!seen[$0]++'
}

# leak_names_root_win <text> <forms>: whether <text> names one of <forms> (newline-separated, lower case, from
# leak_win_root_forms) as a whole path: the form starts the text or follows a space, =, a quote, ; or , (a list such
# as NODE_PATH), or, for a drive form (c:/... or c:\...), a / (a file:/// URL); and is followed by /, \, =, a space, a
# quote, ; , or the end. So kt123 never matches kt1234, and /tmp/kt484 never matches C:/other/tmp/kt484. Case-blind,
# because Windows paths are. The text goes in on stdin (a native command line can be longer than one environment
# variable may hold). Pure: no process is read.
leak_names_root_win() {
  printf '%s\n' "$1" | LEAK_FORMS="$2" awk '{ t = t (NR > 1 ? "\n" : "") tolower($0) } END {
    n = split(ENVIRON["LEAK_FORMS"], f, "\n"); q = sprintf("%c", 39)
    for (i = 1; i <= n; i++) {
      if (f[i] == "") continue
      drive = (f[i] ~ /^[a-z]:[\/\\]/)
      off = 0; s = t
      while ((k = index(s, f[i])) > 0) {
        at = off + k
        b = (at == 1) ? "" : substr(t, at - 1, 1)
        c = substr(t, at + length(f[i]), 1)
        if ((b == "" || b == " " || b == "\t" || b == "=" || b == "\"" || b == q || b == ";" || b == "," || (drive && b == "/")) && (c == "" || c == "/" || c == "\\" || c == "=" || c == " " || c == "\"" || c == q || c == ";" || c == ",")) exit 0
        off = at; s = substr(t, at + 1)
      }
    }
    exit 1 }'
}

# leak_win_root_rows <rows> <forms>: only the rows whose text contains one of <forms> anywhere, case-blind, in one awk
# pass, as leak_root_lines does on the Mac (kosmos#9117): leak_names_root_win starts a process per row, and on Windows
# most native processes read as orphans. leak_names_root_win stays the judge of each row that is left.
leak_win_root_rows() {
  LEAK_FORMS="$2" awk 'BEGIN { n = split(ENVIRON["LEAK_FORMS"], f, "\n") } { t = tolower($0); for (i = 1; i <= n; i++) if (f[i] != "" && index(t, f[i])) { print; next } }' <<< "$1"
}

# leak_win_snap: every Windows process, one line each: pid, parent pid, age in whole seconds, start ticks, command line
# (its line breaks flattened to spaces, so a multi-line argv cannot pose as another process's row).
# Cut at 20 s, like the watchdog's own (a stuck WMI query); empty when powershell is missing or refuses.
leak_win_snap() {
  command -v powershell >/dev/null 2>&1 || return 0
  timeout 20 powershell -NoProfile -NonInteractive -Command '$now = Get-Date; Get-CimInstance Win32_Process | ForEach-Object { "{0} {1} {2} {3} {4}" -f $_.ProcessId, $_.ParentProcessId, [int64]($now - $_.CreationDate).TotalSeconds, $_.CreationDate.Ticks, ($_.CommandLine -replace "[\r\n]+", " ") }' 2>/dev/null | tr -d '\r'   # gnu-ok: Windows only (Git Bash ships coreutils timeout)
}

# leak_win_rows <me>: every Windows process as "winpid<TAB>orphan<TAB>mine<TAB>ticks<TAB>command line" (leak_win_join
# says what orphan and mine mean). Returns 2, printing nothing, when the snapshot came back empty.
leak_win_rows() {
  local me="$1" d pp wp procs snap
  procs="$(for d in /proc/[0-9]*; do
    pp=""; wp=""; read -r pp 2>/dev/null < "$d/ppid"; read -r wp 2>/dev/null < "$d/winpid"
    [ -n "$pp" ] && [ -n "$wp" ] || continue
    printf 'M %s %s %s\n' "${d#/proc/}" "$pp" "$wp"
  done)"
  snap="$(leak_win_snap)"
  [ -n "$snap" ] || return 2
  { printf '%s\n' "$procs"; printf '%s\n' "$snap" | awk '$1 ~ /^[0-9]+$/ && $2 ~ /^[0-9]+$/ && $3 ~ /^-?[0-9]+$/ && $4 ~ /^[0-9]+$/ { print "W " $0 }'; } | leak_win_join "$me"
}

# leak_win_join <me>: the join itself, pure (stdin, no process read), so a Mac can test it on the shapes measured on
# Windows: "M <msys pid> <msys parent> <Windows pid>" lines from /proc and "W <pid> <parent> <age> <ticks> <command line>"
# lines from the snapshot, in; leak_win_rows' rows, out. <me> itself is left out.
#  Start ticks (about 6.4e17) are compared as awk numbers, so to about 13 microseconds: far finer than a pid reuse.
#  The pid@ticks keys the checks match on keep them as text, exactly. The snapshot has no KOSMOS_TEST_WIN_SNAP_EMPTY
#  seam (that one is the watchdog's); the empty-snapshot arms stand in a powershell instead.
#  - mine: a descendant of msys pid <me> through /proc, or a Windows descendant of one of those (so a Git Bash process
#    this run's own node started through bash is this run's, though its msys parent is 1).
#  - orphan: walk up the Windows parents, passing through a stub: a bash that is not in /proc, directly above a process
#    that is (as every measured stub was). A bash above anything else, such as another installation's shell (MSYS2,
#    Cygwin) that is never in this /proc, is a live owner, not a stub. A parent that is gone,
#    or started after its child (a reused pid), makes it an orphan; any other live parent (an msys process, or a
#    Windows program) means something still owns it. An msys process with a live msys parent is never an orphan.
leak_win_join() {
  awk -v me="$1" '
    function prog(c,   p) { p = c; if (p ~ /^"/) { sub(/^"/, "", p); sub(/".*/, "", p) } else sub(/ .*/, "", p); sub(/.*[\/\\]/, "", p); return tolower(p) }
    $1 == "M" { mpar[$2] = $3; mwin[$2] = $4; bywin[$4] = $2; next }
    $1 == "W" { n++; wp[n] = $2; wpar[$2] = $3; wtick[$2] = $5; c = $0; sub(/^W +[0-9]+ +[0-9]+ +-?[0-9]+ +[0-9]+ ?/, "", c); wcmd[$2] = c; next }
    END {
      mine[me] = 1
      do { grew = 0; for (p in mpar) if (!(p in mine) && (mpar[p] in mine)) { mine[p] = 1; grew = 1 } } while (grew)
      for (p in mine) if (p in mwin) minewin[mwin[p]] = 1
      for (i = 1; i <= n; i++) {
        w = wp[i]
        if ((w in bywin) && bywin[w] == me) continue
        if ((w in bywin) && mpar[bywin[w]] != 1) orphan = 0
        else {
          orphan = 0; x = w
          for (k = 0; k < 64; k++) {
            y = wpar[x]
            if (!(y in wtick) || wtick[y] + 0 > wtick[x] + 0) { orphan = 1; break }
            if ((x in bywin) && !(y in bywin) && (prog(wcmd[y]) == "bash" || prog(wcmd[y]) == "bash.exe")) { x = y; continue }
            break
          }
        }
        ours = ((w in bywin) && (bywin[w] in mine)) ? 1 : 0
        if (!ours) {
          x = w
          for (k = 0; k < 64; k++) {
            if (!(x in wpar)) break
            y = wpar[x]; if (!(y in wtick) || wtick[y] + 0 > wtick[x] + 0) break
            if (y in minewin) { ours = 1; break }
            x = y
          }
        }
        printf "%s\t%s\t%s\t%s\t%s\n", w, orphan, ours, wtick[w], wcmd[w]
      }
    }'
}

# The program a command line runs, for a one-line report: its first word, or its first quoted run.
leak_win_prog() {
  case "$1" in \"*) local r="${1#\"}"; printf '%s' "${r%%\"*}" ;; *) printf '%s' "${1%% *}" ;; esac
}

# leak_process_check on Windows: as above, an orphan that names the root, judged on two snapshots at least a second
# apart (by Windows pid AND start ticks, so a pid reused in between is not taken), stopped with taskkill //F and printed. One that
# taskkill could not stop is printed too, saying so, and still makes the check fail.
leak_process_check_win() {
  local root="${1%/}" forms rows cands="" found=0 w o m t c rc
  [ -n "$root" ] || return 0
  forms="$(leak_win_root_forms "$root")"
  if ! rows="$(leak_win_rows "$$")"; then
    echo "run-tests: the Windows process snapshot came back empty, so the leftover-process check did not run (#4273, kosmos#9278)" >&2
    return 0
  fi
  while IFS=$'\t' read -r w o m t c; do
    [ "$o" = 1 ] || continue
    leak_names_root_win "$c" "$forms" || continue
    cands="$cands $w@$t "
  done <<< "$(leak_win_root_rows "$rows" "$forms")"
  [ -n "${cands// /}" ] || return 0
  sleep 1
  if ! rows="$(leak_win_rows "$$")"; then
    echo "run-tests: the Windows process snapshot came back empty on its second look, so the leftover processes the first one saw were not judged (#4273, kosmos#9278)" >&2
    return 0
  fi
  while IFS=$'\t' read -r w o m t c; do
    [ "$o" = 1 ] || continue
    case "$cands" in *" $w@$t "*) ;; *) continue ;; esac
    leak_names_root_win "$c" "$forms" || continue
    taskkill //F //PID "$w" >/dev/null 2>&1; rc=$?
    [ "$rc" = 128 ] && continue
    if [ "$rc" = 0 ]; then echo "process $w: $(leak_win_prog "$c")"; else echo "process $w: $(leak_win_prog "$c") (taskkill could not stop it: $rc)"; fi
    found=1
  done <<< "$(leak_win_root_rows "$rows" "$forms")"
  return "$found"
}

# leak_process_stop_root on Windows: this run's own processes (orphaned, or descended from this shell) that name the
# root, stopped with taskkill //F, one line each. A process is stopped only if a second snapshot, taken just before,
# still shows it (same Windows pid AND start ticks) as this run's and naming the root: a pid freed and reused by
# another agent's process in between is not ours. That snapshot takes a few seconds, so the window it leaves before each
# taskkill is that long, not none. Never this shell or the subshell running this. Always returns 0 (an exit trap must not fail).
leak_process_stop_root_win() {
  local root="${1%/}" forms rows cands="" w o m t c self=""
  [ -n "$root" ] || return 0
  read -r self 2>/dev/null < "/proc/${BASHPID:-$$}/winpid"
  forms="$(leak_win_root_forms "$root")"
  if ! rows="$(leak_win_rows "$$")"; then
    echo "run-tests: the Windows process snapshot came back empty, so this run's leftover processes were not stopped (#8890, kosmos#9278)" >&2 2>/dev/null || true
    return 0
  fi
  while IFS=$'\t' read -r w o m t c; do
    [ -n "$w" ] || continue
    [ "$w" = "$self" ] && continue
    [ "$o" = 1 ] || [ "$m" = 1 ] || continue
    leak_names_root_win "$c" "$forms" || continue
    cands="$cands $w@$t "
  done <<< "$(leak_win_root_rows "$rows" "$forms")"
  [ -n "${cands// /}" ] || return 0
  if ! rows="$(leak_win_rows "$$")"; then
    echo "run-tests: the Windows process snapshot came back empty on its second look, so this run's leftover processes were not stopped (#8890, kosmos#9278)" >&2 2>/dev/null || true
    return 0
  fi
  while IFS=$'\t' read -r w o m t c; do
    [ -n "$w" ] || continue
    [ "$w" = "$self" ] && continue
    case "$cands" in *" $w@$t "*) ;; *) continue ;; esac
    [ "$o" = 1 ] || [ "$m" = 1 ] || continue
    leak_names_root_win "$c" "$forms" || continue
    taskkill //F //PID "$w" >/dev/null 2>&1 || continue
    echo "run-tests: stopped process $w this run left running: $(leak_win_prog "$c") (#8890)" 2>/dev/null || true
  done <<< "$(leak_win_root_rows "$rows" "$forms")"
  return 0
}

# The family name of a temp entry, so every run of one test maps to one name:
#  - the random tail: the last token if it is 6 (node mkdtemp) or 10 (macOS mktemp)
#    characters after a separator, otherwise the last 6 characters (a mkdtemp prefix
#    with no separator, `avatarverAbC123` -> `avatarver`);
#  - a random token INSIDE the name (`aoc-state.0LbKWm.polls` -> `aoc-state.polls`):
#    exactly 6 or 10 characters mixing letters with digits or upper with lower case;
#  - a digit-only token (a pid: `kosmos-flags-32868.txt` -> `kosmos-flags.txt`) and a
#    run of 10+ digits (a millisecond timestamp: `yarn--1790560282614-0` -> `yarn`).
# A name that normalises to nothing is reported as `(unnamed)`, never skipped.
leak_family() {
  printf '%s\n' "$1" | awk '
    function random(t) {
      if (length(t) != 6 && length(t) != 10) return 0
      return (t ~ /[0-9]/ && t ~ /[A-Za-z]/) || (t ~ /[a-z]/ && t ~ /[A-Z]/)
    }
    {
      s = $0
      # The TRAILING 6/10-character token after a separator is always the random tail,
      # whatever its case mix (an all-lowercase tail is still random). With no separator,
      # the last 6 go only when they look random, so a real name (`readme`) is kept.
      if (match(s, /[-_.][A-Za-z0-9]+$/) && (RLENGTH == 7 || RLENGTH == 11)) s = substr(s, 1, RSTART)
      else if (s ~ /[A-Za-z0-9][A-Za-z0-9][A-Za-z0-9][A-Za-z0-9][A-Za-z0-9][A-Za-z0-9]$/ && length(s) > 6 && random(substr(s, length(s) - 5))) s = substr(s, 1, length(s) - 6)
      gsub(/[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]+/, "", s)
      out = ""
      while (match(s, /[-_.]/)) {
        tok = substr(s, 1, RSTART - 1); sep = substr(s, RSTART, 1); s = substr(s, RSTART + 1)
        # A dropped token takes its separator with it: the NEXT separator replaces the
        # one before it, so `flags-32868.txt` reads `flags.txt`.
        # The FIRST token is the prefix a test chose, never random (`sweep2-`, `win32s-`): a
        # measured trace of the suite found no mkdtemp without a named prefix.
        if (out != "" && (random(tok) || tok ~ /^[0-9]+$/)) { if (out ~ /[-_.]$/) out = substr(out, 1, length(out) - 1) sep; continue }
        out = out tok sep
      }
      if (out == "" || (!random(s) && s !~ /^[0-9]+$/)) out = out s
      gsub(/[-_.]+$/, "", out); gsub(/^[-_.]+/, "", out); gsub(/[-_]+\./, ".", out)
      print (out == "" ? "(unnamed)" : out)
    }'
}

# _kts_held <dir>: what a kts- dir holds besides .kts-owner (and tmpscope's .kts-owner.new), five names then a count, for leak_kts_owners (#6362).
_kts_held() {
  local d="$1" held n shown part=""
  # The whole listing is read first (no early-closing pipe, which under set -e and pipefail could end the guard).
  # find's own status, not the pipeline's (whose status is the last stage's). A walk that failed part way (an
  # entry removed under it by a process still writing) keeps what it did print, marked incomplete.
  held=$(find "$d" -mindepth 1 -maxdepth 1 ! -name .kts-owner ! -name .kts-owner.new 2>/dev/null) || part=" (listing incomplete)"
  held=$(printf '%s\n' "$held" | sed 's|.*/||' | LC_ALL=C sort | sed '/^$/d')
  n=$(printf '%s' "$held" | grep -c . || true)
  shown=$(printf '%s\n' "$held" | sed -n '1,5p' | paste -sd ' ' -)
  if [ "${n:-0}" -gt 5 ]; then shown="${shown} (and $((n - 5)) more)"; fi
  if [ -n "$part" ] && [ -z "$shown" ]; then shown="(could not list)"; part=""; fi
  printf '%s\n' "${shown:-nothing}${part}"
}

# leak_kts_owners <root>: one line per `kts-` dir left in <root>, naming the test file that made it. A `kts-` dir
# is test-support/tmpscope.js's per-process TMPDIR, swept when that process exits, so one left behind means its
# sweep did not run or failed (a kill it cannot catch, a process still running, an rmSync error); tmpscope writes
# `.kts-owner` (#6061) so the report can say which file to look at. Safe under `set -e`: a read of an empty or
# unterminated owner line (a kill during the write) still reports.
# #6362: an owner line with a third field ("survived its sweep") means the sweep ran and the dir outlived it (a
# process the file started was still writing there, or something in it could not be removed). A dir with NO owner can
# be what a process the test started and left running leaves when it makes the dir again after the test ended (the
# sweep took .kts-owner with it; reproduced for #6362, how often is not measured); a tmpscope older than #6061 or a
# failed owner write leaves the same. So the report lists what the dir holds, whose names often say which test's
# process it was.
leak_kts_owners() {
  local root="${1%/}" d owner rest pid why shown unfinished aside
  for d in "$root"/kts-*; do
    [ -d "$d" ] || continue
    # A dir the guard cannot search hides whether it has an owner, so it says only that.
    if [ ! -x "$d" ]; then echo "  ${d##*/}: cannot be read here, so its owner is unknown"; continue; fi
    owner=""
    if [ -f "$d/.kts-owner" ] && [ ! -r "$d/.kts-owner" ]; then echo "  ${d##*/}: its owner file cannot be read here"; continue; fi
    if [ -f "$d/.kts-owner" ]; then IFS= read -r owner < "$d/.kts-owner" || true; fi
    # tmpscope rewrites a survived dir's owner aside (.kts-owner.new) and renames it in; a kill between the two leaves
    # only the aside copy, which still names the file.
    unfinished=""
    if [ -e "$d/.kts-owner.new" ]; then
      # Only the rewrite after a survived sweep writes .kts-owner.new, so its presence alone says the sweep ran.
      if [ ! -r "$d/.kts-owner.new" ] && [ -z "$owner" ]; then
        echo "  ${d##*/}: its exit sweep ran and the dir survived it, but its owner copy cannot be read here; it holds: $(_kts_held "$d")"
        continue
      fi
      aside=""; [ -r "$d/.kts-owner.new" ] && { IFS= read -r aside < "$d/.kts-owner.new" || true; }
      unfinished="; its owner rewrite did not finish"
      [ -n "$aside" ] && owner=$aside
      if [ -n "$owner" ]; then
        owner="${owner%%$'\t'survived its sweep}"
        # A line cut before its tab has no pid field: say so, or the marker would land where the pid is read.
        case "$owner" in *$'\t'*) ;; *) owner="$owner"$'\t'"pid unknown" ;; esac
        owner="$owner"$'\t'"survived its sweep"
      else
        echo "  ${d##*/}: its exit sweep ran and the dir survived it, but the owner rewrite was cut, so its owner is unknown; it holds: $(_kts_held "$d")"
        continue
      fi
    fi
    if [ -n "$owner" ]; then
      pid="pid unknown"
      why="its exit sweep did not run (killed, still running, or the sweep failed)"
      case "$owner" in
        *$'\t'*)
          rest=${owner#*$'\t'}
          pid=${rest%%$'\t'*}
          case "$rest" in *$'\t'"survived its sweep") why="its exit sweep ran but the dir survived it (a process it started was still writing there, or something in it could not be removed)" ;; esac ;;
      esac
      case "$why" in
        *survived*) echo "  ${d##*/}: made by ${owner%%$'\t'*} ($pid); $why$unfinished; it holds: $(_kts_held "$d")" ;;
        *) echo "  ${d##*/}: made by ${owner%%$'\t'*} ($pid); $why" ;;
      esac
    elif [ -f "$d/.kts-owner" ]; then
      # An EMPTY owner file was cut while tmpscope wrote it at creation (its later rewrite goes aside and is renamed
      # in, so it cannot empty one); a remade dir has none at all.
      echo "  ${d##*/}: owner file empty (most likely the test was killed while tmpscope wrote it)"
    else
      shown=$(_kts_held "$d")
      echo "  ${d##*/}: no owner recorded: made again after its test ended, by a process that test started and left running, or by a tmpscope older than #6061 (or its write failed); it holds: ${shown}"
    fi
  done
}

# leak_tmp_check <root> <allowlist>: the families of entries left inside <root> that
# no allowlist line matches. A line is a family name or a shell glob
# (`aoc-state.*.polls`); `#` starts a comment. Allowlisted families that left nothing
# are counted and named on one closing line (so the list can shrink without burying a failure).
# #5907: named, because a count alone could not say which line to delete. One clean run is
# not proof a family is gone: some leak only when a test fails.
leak_tmp_check() {
  local root="${1%/}" allow="$2" found=0 n fam pat ok left allowed unused=0 line unused_names=""
  [ -d "$root" ] || return 0
  # One line per family: count, family, TAB, one raw name (so a report says what to fix).
  local ex
  left=$(find "$root" -mindepth 1 -maxdepth 1 2>/dev/null | while IFS= read -r p; do printf '%s\t%s\n' "$(leak_family "${p##*/}")" "${p##*/}"; done \
    | LC_ALL=C sort | awk -F '\t' '{ n[$1]++; if (!($1 in e)) e[$1] = $2 } END { for (f in n) print n[f] " " f "\t" e[f] }')
  allowed=""
  [ -f "$allow" ] && allowed=$(sed 's/#.*//; s/[[:space:]]*$//; s/^[[:space:]]*//' "$allow" | grep -v '^$' | LC_ALL=C sort -u)
  while IFS= read -r line; do
    [ -n "$line" ] || continue
    ex=${line##*$'\t'}; line=${line%$'\t'*}; n=${line%% *}; fam=${line#* }
    ok=0
    while IFS= read -r pat; do
      [ -n "$pat" ] || continue
      # shellcheck disable=SC2254  # the pattern is a glob on purpose
      case "$fam" in $pat) ok=1; break ;; esac
    done <<< "$allowed"
    if [ "$ok" -eq 0 ]; then
      echo "temp: $n x $fam (not on the allowlist; e.g. $ex)"; found=1
      [ "$fam" = kts ] && leak_kts_owners "$root"
    fi
  done <<< "$left"
  while IFS= read -r pat; do
    [ -n "$pat" ] || continue
    ok=0
    while IFS= read -r line; do
      line=${line%$'\t'*}; fam=${line#* }
      # shellcheck disable=SC2254
      case "$fam" in $pat) ok=1; break ;; esac
    done <<< "$left"
    if [ "$ok" -eq 0 ]; then unused=$((unused + 1)); unused_names="${unused_names:+$unused_names, }$pat"; fi
  done <<< "$allowed"
  [ "$unused" -gt 0 ] && echo "note: $unused allowlisted families left nothing this run ($unused_names); remove any that no longer leak from $(basename "$allow") (one clean run is not proof)"
  return "$found"
}

# leak_guard_after_suite <labels-before-file> <root> <allowlist>: all three checks,
# each run whatever the others found, their findings on stdout. Returns 1 if any found
# a leak. A missing labels file skips only the launchd check. The labels file is
# removed once used: it usually lives inside <root>, and the temp check must not count
# the guard's own file as a leak.
leak_guard_after_suite() {
  local before="$1" root="$2" allow="$3" bad=0
  if [ -n "$before" ] && [ -f "$before" ]; then
    leak_launchd_check "$before" "$root" || bad=1
    rm -f "$before"
  fi
  leak_process_check "$root" || bad=1
  leak_tmp_check "$root" "$allow" || bad=1
  return "$bad"
}
