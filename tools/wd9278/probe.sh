#!/bin/bash
# #9278 MEASUREMENT ONLY: how a Windows snapshot sees node started from Git Bash, and its children.
set +e
node -e 'const {spawn}=require("child_process"); spawn(process.execPath,["-e","setTimeout(()=>{},30000)","child-of-node"],{stdio:"ignore"}); setTimeout(()=>{},30000)' probe-marker &
NP=$!
sleep 3
echo "bash msys pid $$ winpid $(cat /proc/$$/winpid)"
echo "node msys pid $NP winpid $(cat /proc/$NP/winpid 2>&1)"; ls /proc/$NP/ 2>&1 | head -20 | tr '\n' ' '; echo
s=$(date +%s%N)
powershell -NoProfile -Command '$now = Get-Date; Get-CimInstance Win32_Process | ForEach-Object { "{0} {1} {2} {3}" -f $_.ProcessId, $_.ParentProcessId, [int]($now - $_.CreationDate).TotalSeconds, $_.CommandLine }' > snap.txt
e=$(date +%s%N); echo "MEASURED: snapshot $(( (e - s) / 1000000 )) ms, $(wc -l < snap.txt) rows"
BW=$(cat /proc/$$/winpid); NW=$(cat /proc/$NP/winpid)
echo "--- rows naming probe-marker or child-of-node"; grep -E "probe-marker|child-of-node" snap.txt | grep -v powershell | cut -c1-200
echo "--- rows whose parent is bash ($BW)"; awk -v p="$BW" '$2 == p' snap.txt | cut -c1-200
echo "--- rows whose parent is node ($NW)"; awk -v p="$NW" '$2 == p' snap.txt | cut -c1-200
echo "--- node's own row"; awk -v p="$NW" '$1 == p' snap.txt | cut -c1-200
s=$(date +%s%N); taskkill //T //F //PID "$NW" ; e=$(date +%s%N); echo "MEASURED: taskkill /T took $(( (e - s) / 1000000 )) ms"
sleep 1; echo "--- after: node row"; powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter 'ProcessId=$NW' | Measure-Object | Select-Object -ExpandProperty Count"
echo "--- after: rows with child-of-node"; powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { \$_.CommandLine -like '*child-of-node*' } | Measure-Object | Select-Object -ExpandProperty Count"
s=$(date +%s%N); powershell -NoProfile -Command 'Get-CimInstance Win32_Process | Out-Null'; e=$(date +%s%N); echo "MEASURED: warm snapshot $(( (e - s) / 1000000 )) ms"
