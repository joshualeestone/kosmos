#!/bin/bash
# kosmos#9278 step 3 MEASUREMENT ONLY: what tells an orphan from a Git Bash process whose native parent is alive.
set -u
snap() { timeout 20 powershell -NoProfile -NonInteractive -Command '$now = Get-Date; Get-CimInstance Win32_Process | ForEach-Object { "{0} {1} {2} {3} {4}" -f $_.ProcessId, $_.ParentProcessId, [int64]($now - $_.CreationDate).TotalSeconds, $_.CreationDate.Ticks, $_.CommandLine }' 2>/dev/null | tr -d '\r'; }
R="${TMPDIR:-/tmp}"; R="${R%/}/kt$$"; mkdir -p "$R"
printf '%s\n' "require('node:http').createServer().listen(0); setInterval(() => {}, 1000);" > "$R/stub.js"
# B: a native node (stays alive) starts bash, which execs node: a Git Bash process whose NATIVE parent lives.
printf '%s\n' "const { spawn } = require('node:child_process'); spawn('bash', ['-c', 'exec node \"' + process.argv[2] + '/stub.js\" --nativelive'], { stdio: 'ignore' }); setInterval(() => {}, 1000);" > "$R/keeper.js"
# C: a native node starts bash (detached), then EXITS: a Git Bash process whose native parent is gone.
printf '%s\n' "const { spawn } = require('node:child_process'); const c = spawn('bash', ['-c', 'exec node \"' + process.argv[2] + '/stub.js\" --nativegone'], { stdio: 'ignore', detached: true }); c.unref(); setTimeout(() => process.exit(0), 800);" > "$R/leaver.js"
RM="$(cygpath -m "$R")"
echo "this bash: msys $$ winpid $(cat /proc/$$/winpid) msys-ppid $(cat /proc/$$/ppid)"
( node "$R/stub.js" --orphanA >/dev/null 2>&1 & )
node "$R/stub.js" --childA >/dev/null 2>&1 &
node "$R/keeper.js" "$RM" >/dev/null 2>&1 &
node "$R/leaver.js" "$RM"
sleep 3
S="$(snap)"
P="$(for d in /proc/[0-9]*; do pp=""; wp=""; read -r pp < "$d/ppid" 2>/dev/null; read -r wp < "$d/winpid" 2>/dev/null; printf '%s %s %s %s\n' "${d#/proc/}" "$pp" "$wp" "$(tr '\0' ' ' < "$d/cmdline" 2>/dev/null | cut -c1-90)"; done)"
row() { printf '%s\n' "$S" | awk -v p="$1" '$1 == p { c = $0; sub(/^[0-9]+ [0-9]+ -?[0-9]+ [0-9]+ ?/, "", c); print "    W " $1 " parent " $2 " ticks " $4 ": " substr(c, 1, 110) }'; }
inproc() { printf '%s\n' "$P" | awk -v w="$1" '$3 == w { print "    in /proc: msys " $1 " msys-ppid " $2 }'; }
for tag in --orphanA --childA --nativelive --nativegone; do
  echo "== $tag"
  w="$(printf '%s\n' "$S" | grep -F -- "stub.js $tag" | awk '{print $1}' | head -1)"
  [ -n "$w" ] || { echo "    NOT RUNNING"; continue; }
  x="$w"
  for k in 1 2 3 4; do
    row "$x"; inproc "$x"
    x="$(printf '%s\n' "$S" | awk -v p="$x" '$1 == p { print $2 }')"
    [ -n "$x" ] || break
    printf '%s\n' "$S" | awk -v p="$x" '$1 == p { f = 1 } END { exit !f }' || { echo "    W $x: NOT IN SNAPSHOT"; break; }
  done
done
for w in $(printf '%s\n' "$S" | grep -F -- "stub.js --" | awk '{print $1}'); do taskkill //F //PID "$w" >/dev/null 2>&1; done
for w in $(printf '%s\n' "$S" | grep -F -- "keeper.js" | awk '{print $1}'); do taskkill //F //PID "$w" >/dev/null 2>&1; done
echo "== done"
