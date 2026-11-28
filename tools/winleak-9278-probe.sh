#!/bin/bash
# kosmos#9278 step 3 MEASUREMENT ONLY (never-merge branch): how a leaked process looks on Windows to Git Bash.
set -u
snap() { timeout 20 powershell -NoProfile -NonInteractive -Command '$now = Get-Date; Get-CimInstance Win32_Process | ForEach-Object { "{0} {1} {2} {3} {4}" -f $_.ProcessId, $_.ParentProcessId, [int64]($now - $_.CreationDate).TotalSeconds, $_.CreationDate.Ticks, $_.CommandLine }' 2>/dev/null | tr -d '\r'; }
ROOT="${TMPDIR:-/tmp}"; ROOT="${ROOT%/}/kt$$"; mkdir -p "$ROOT"
echo "== Q1 root spellings"
echo "msys:   $ROOT"
echo "w:      $(cygpath -w "$ROOT")"
echo "m:      $(cygpath -m "$ROOT")"
echo "w -l:   $(cygpath -w -l "$ROOT" 2>&1)"
echo "pwd -P: $(cd "$ROOT" && pwd -P)"
echo "pwd -W: $(cd "$ROOT" && pwd -W 2>&1)"
echo "node tmpdir with TEMP=ROOT: $(TEMP="$ROOT" TMP="$ROOT" node -p 'require("os").tmpdir()')"
echo "this bash: msys pid $$, winpid $(cat /proc/$$/winpid)"
cat > "$ROOT/stub.js" <<'JS'
const s = require('http').createServer(); s.listen(0); setInterval(() => {}, 1000);
JS
cat > "$ROOT/spawner.js" <<'JS'
const { spawn } = require('child_process'); const path = require('path');
const c = spawn(process.execPath, [path.join(__dirname, 'stub.js'), '--grand'], { detached: true, stdio: 'ignore' }); c.unref();
console.log('spawner started grandchild pid ' + c.pid); setTimeout(() => process.exit(0), 500);
JS
echo "== Q2 orphan: started from a subshell that exits"
( node "$ROOT/stub.js" --orphan >/dev/null 2>&1 & echo "subshell bash winpid $(cat /proc/$BASHPID/winpid), node msys pid $!" )
echo "== Q3 child of this shell"
node "$ROOT/stub.js" --child >/dev/null 2>&1 & CH=$!
echo "child msys pid $CH, winpid $(cat /proc/$CH/winpid 2>&1), /proc ppid $(cat /proc/$CH/ppid 2>&1)"
echo "== Q4 grandchild whose node parent exits (node spawn, detached)"
node "$ROOT/spawner.js"
echo "== Q4b grandchild, NOT detached"
cat > "$ROOT/spawner2.js" <<'JS'
const { spawn } = require('child_process'); const path = require('path');
const c = spawn(process.execPath, [path.join(__dirname, 'stub.js'), '--grand2'], { stdio: 'ignore' }); c.unref();
console.log('spawner2 started grandchild pid ' + c.pid); setTimeout(() => process.exit(0), 500);
JS
node "$ROOT/spawner2.js"
sleep 2
echo "== snapshot timing"
t0=$(date +%s%N); S="$(snap)"; t1=$(date +%s%N); echo "snapshot ms: $(( (t1 - t0) / 1000000 )), rows: $(printf '%s\n' "$S" | wc -l)"
B="$(basename "$ROOT")"
echo "== rows naming the root (any spelling: grep -i $B)"
printf '%s\n' "$S" | grep -i -- "$B" | grep -v -i -e powershell -e 'grep' | cut -c1-260
echo "== for each such row: does its parent exist, and is the parent older"
printf '%s\n' "$S" | grep -i -- "$B" | grep -v -i -e powershell -e grep | while read -r pid ppid age ticks cmd; do
  prow="$(printf '%s\n' "$S" | awk -v p="$ppid" '$1 == p')"
  if [ -z "$prow" ]; then echo "pid $pid: parent $ppid NOT in snapshot"; else
    pt="$(printf '%s\n' "$prow" | awk '{print $4}')"; pc="$(printf '%s\n' "$prow" | cut -d' ' -f5- | cut -c1-80)"
    if [ "$pt" -le "$ticks" ]; then rel=older; else rel=NEWER; fi
    echo "pid $pid: parent $ppid in snapshot, $rel than child, parent cmd: $pc"
  fi
done
echo "== the snapshot row of this bash (winpid)"
printf '%s\n' "$S" | awk -v p="$(cat /proc/$$/winpid)" '$1 == p' | cut -c1-200
echo "== does kill (msys) reach the orphan? list msys /proc for the orphan"
for d in /proc/[0-9]*; do c="$(tr '\0' ' ' < "$d/cmdline" 2>/dev/null)"; case "$c" in *"--orphan"*|*"--grand"*) echo "msys ${d#/proc/} winpid $(cat $d/winpid) ppid $(cat $d/ppid): $c" ;; esac; done
echo "== Q5 taskkill each row naming the root"
printf '%s\n' "$S" | grep -i -- "$B" | grep -v -i -e powershell -e grep | while read -r pid rest; do
  t0=$(date +%s%N); taskkill //F //PID "$pid" >/dev/null 2>&1; rc=$?; t1=$(date +%s%N)
  tl="$(tasklist //FI "PID eq $pid" //NH 2>/dev/null | tr -d '\r')"
  case "$tl" in *" $pid "*) alive=ALIVE ;; *) alive=gone ;; esac
  echo "taskkill $pid rc=$rc in $(( (t1 - t0) / 1000000 )) ms, then $alive"
done
echo "== Q6 taskkill rc for a pid that does not exist"
taskkill //F //PID 999999 >/dev/null 2>&1; echo "rc=$?"
echo "== after: rows naming the root"
snap | grep -i -- "$B" | grep -v -i -e powershell -e grep | cut -c1-200
echo "== done"
