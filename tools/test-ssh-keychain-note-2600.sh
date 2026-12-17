#!/bin/bash
# kosmos#2600: a Kosmos launched DIRECTLY (cmd_start's nohup path) from a session that cannot use the login Keychain
# (a remote SSH session is the usual one) says so in one sentence, with the fix, and goes ahead. A supervised start
# (launchd, the person's desktop session) and an already-running board say nothing.
# The CLI is SOURCED (it returns before its dispatch when sourced), so nothing here starts a board; the function is
# called directly. KOSMOS_UNAME stands in for the platform, KOSMOS_SECURITY_BIN for `security`, and KOSMOS_OSASCRIPT_BIN
# for the question whether the session has a desktop (kosmos#5246); the arms say "none", the SSH case, unless they pass another.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/.." && pwd)"
T="$(mktemp -d "${TMPDIR:-/tmp}/test-ssh-keychain-note-2600.XXXXXXXXXX")"; trap 'rm -rf "$T"' EXIT
mkdir -p "$T/home" "$T/kh"
fails=0
pass() { echo "PASS  $1"; }
fail() { echo "FAIL  $1"; fails=$((fails+1)); }
# A clean shell: sandbox HOME and KOSMOS_HOME (every path the CLI writes hangs off KOSMOS_HOME), nothing inherited.
note() {  # [VAR=value...]
  env -i PATH=/usr/bin:/bin HOME="$T/home" KOSMOS_HOME="$T/kh" KOSMOS_OSASCRIPT_BIN="$T/osa-none" "$@" \
    bash -c '. "$1/install/kosmos" >/dev/null 2>&1; keychain_note; echo "rc=$?"' _ "$REPO"
}
session() { printf '#!/bin/sh\n%s\n' "$2" > "$T/osa-$1"; chmod +x "$T/osa-$1"; printf '%s' "$T/osa-$1"; }   # <name> <what it runs>
session none 'echo none' >/dev/null
SAID="cannot read this computer's Keychain"
# A stand-in `security`: records its arguments, then answers with the code asked for (or hangs).
stub() {  # <name> <exit code | hang>
  local f="$T/$1"
  if [ "$2" = hang ]; then printf '#!/bin/sh\necho "$@" > "%s.args"\nsleep 10\n' "$f" > "$f"
  else printf '#!/bin/sh\necho "$@" > "%s.args"\nexit %s\n' "$f" "$2" > "$f"; fi
  chmod +x "$f"; printf '%s' "$f"
}

out="$(note KOSMOS_UNAME=Darwin KOSMOS_SECURITY_BIN="$(stub s36 36)")"
case "$out" in *"$SAID"*) pass "rc 36 (no interaction allowed: the SSH case) gives the note" ;; *) fail "no note on rc 36: $out" ;; esac
case "$out" in *'kosmos restart'*'on the Mac itself'*) pass "and names the fix: kosmos restart on the Mac itself" ;; *) fail "the note does not name the fix: $out" ;; esac
case "$out" in *'SSH session is the usual reason'*) case "$out" in *'Tell the person who runs this computer'*) fail "a person got the agent's wording: $out" ;; *) pass "a person gets the person's wording, not the agent's" ;; esac ;; *) fail "the person's wording is missing: $out" ;; esac
case "$out" in *'rc=0'*) pass "and goes ahead (advice, never a refusal)" ;; *) fail "the note did not return 0: $out" ;; esac
[ "$(cat "$T/s36.args" 2>/dev/null)" = "show-keychain-info" ] && pass "it asks exactly 'security show-keychain-info' (the default keychain, the one claude reads)" \
  || fail "the probe was asked: '$(cat "$T/s36.args" 2>/dev/null)'"

# kosmos#5246: with a desktop, the keychain check can leave macOS's password window up, so it must not run at all. Each
# stand-in `security` here would answer 36, so a check that did run would also give the note.
unasked() {  # <stub name> <what> <output>
  if [ -e "$T/$1.args" ]; then fail "$2: the keychain was asked"; else pass "$2: the keychain is never asked"; fi
  case "$3" in *"$SAID"*) fail "$2: gave the note" ;; *'rc=0'*) pass "$2: no note, and the start goes ahead" ;; *) fail "$2: did not return 0: $3" ;; esac
}
unasked d36 "a session with a desktop" "$(note KOSMOS_UNAME=Darwin KOSMOS_SECURITY_BIN="$(stub d36 36)" KOSMOS_OSASCRIPT_BIN="$(session desk 'echo desktop')")"
unasked e36 "macOS does not say" "$(note KOSMOS_UNAME=Darwin KOSMOS_SECURITY_BIN="$(stub e36 36)" KOSMOS_OSASCRIPT_BIN="$(session empty 'exit 1')")"
unasked m36 "no osascript" "$(note KOSMOS_UNAME=Darwin KOSMOS_SECURITY_BIN="$(stub m36 36)" KOSMOS_OSASCRIPT_BIN="$T/no-such-osascript")"
t0=$(date +%s); out="$(note KOSMOS_UNAME=Darwin KOSMOS_SECURITY_BIN="$(stub h36 36)" KOSMOS_OSASCRIPT_BIN="$(session slow 'exec perl -e "select(undef, undef, undef, 10)"')" 2>&1)"; t1=$(date +%s)
unasked h36 "the desktop question hangs" "$out"
[ $((t1 - t0)) -le 6 ] && pass "and that question is cut within its 3 s bound (took $((t1 - t0)) s)" || fail "a hung desktop question held the start for $((t1 - t0)) s"
if [ "$(uname -s)" = Darwin ]; then   # the real question, on the Mac this runs on: it touches no keychain
  for _try in 1 2 3; do   # a busy machine can be slower than the 3 s cut the first time
    real="$(env -i PATH=/usr/bin:/bin HOME="$T/home" KOSMOS_HOME="$T/kh" bash -c '. "$1/install/kosmos" >/dev/null 2>&1; _session_desktop' _ "$REPO")"
    [ -z "$real" ] || break
  done
  case "$real" in desktop|none) pass "the real question is answered here: $real" ;; *) fail "the real question gave: '$real'" ;; esac
else echo "SKIP  the real desktop question needs macOS"; fi

out="$(note KOSMOS_UNAME=Darwin KOSMOS_SECURITY_BIN="$(stub s0 0)")"
case "$out" in *"$SAID"*) fail "CONTROL: rc 0 (the Keychain answers) gave the note" ;; *) pass "CONTROL: rc 0 (the Keychain answers) says nothing" ;; esac
out="$(note KOSMOS_UNAME=Darwin KOSMOS_SECURITY_BIN="$(stub s50 50)")"
case "$out" in *"$SAID"*) fail "rc 50 (no keychain) gave the note" ;; *) pass "rc 50 (no keychain found) is not this cause: no note" ;; esac
t0=$(date +%s); out="$(note KOSMOS_UNAME=Darwin KOSMOS_SECURITY_BIN="$(stub shang hang)" 2>&1)"; t1=$(date +%s)
case "$out" in *"$SAID"*) fail "a hung probe gave the note" ;; *) pass "a probe that hangs (a dialog nobody answers) says nothing" ;; esac
[ $((t1 - t0)) -le 6 ] && pass "and is cut within the 3 s bound (took $((t1 - t0)) s)" || fail "a hung probe held the start for $((t1 - t0)) s"
case "$out" in *[Aa]larm*) fail "the cut printed the shell's signal report to the terminal: $out" ;; *) pass "and the cut prints nothing (no Alarm clock line)" ;; esac
# Covers the OUTCOME (no note), not the command -v guard alone: perl's failed exec also exits 0, so the guard is a
# belt, and either way a missing security says nothing.
out="$(note KOSMOS_UNAME=Darwin KOSMOS_SECURITY_BIN="$T/no-such-security")"
case "$out" in *"$SAID"*) fail "a missing security gave the note" ;; *) pass "no security binary: no note" ;; esac
out="$(note KOSMOS_UNAME=Darwin KOSMOS_SECURITY_BIN="$(stub s36b 36)" KOSMOS_NO_KEYCHAIN_NOTE=1)"
case "$out" in *"$SAID"*) fail "KOSMOS_NO_KEYCHAIN_NOTE=1 did not silence it" ;; *) pass "KOSMOS_NO_KEYCHAIN_NOTE=1 (the installer) silences it" ;; esac
out="$(note KOSMOS_UNAME=Linux KOSMOS_SECURITY_BIN="$(stub s36c 36)")"
case "$out" in *"$SAID"*) fail "a non-Mac host got the Keychain note" ;; *) pass "a non-Mac host says nothing (there is no login Keychain)" ;; esac
out="$(note KOSMOS_UNAME=Darwin KOSMOS_SECURITY_BIN="$(stub s36d 36)" KOSMOS_AGENT_SESSION=some-agent)"
case "$out" in *'Tell the person who runs this computer'*) pass "an agent is told to ask the person, not to run it" ;; *) fail "agent wording: $out" ;; esac

# Sourcing the CLI must touch neither HOME nor KOSMOS_HOME (every arm relies on that). Control first: the check
# itself goes red on a written file, or a green answer would mean nothing.
empty() { [ -z "$(find "$T/home" "$T/kh" -mindepth 1 2>/dev/null | head -1)" ]; }
: > "$T/kh/probe-file"; if empty; then fail "CONTROL: the emptiness check missed a written file"; else pass "CONTROL: the emptiness check sees a written file"; fi
rm -f "$T/kh/probe-file"
empty && pass "sourcing the CLI wrote nothing to HOME or KOSMOS_HOME" || fail "sourcing wrote: $(find "$T/home" "$T/kh" -mindepth 1 | head -3 | tr '\n' ' ')"

# Placement: called inside cmd_start, AFTER the supervised branch returns, right before the direct launch; and not
# from the dispatch (where it would also fire on an already-running board and on a supervised start).
K="$REPO/install/kosmos"
body="$(awk '/^cmd_start\(\) \{/{f=1} f{print} f&&/^}$/{exit}' "$K")"
sup="$(printf '%s\n' "$body" | grep -n '_kosmos_board_supervised; then' | head -1 | cut -d: -f1)"
supfi="$(printf '%s\n' "$body" | awk -v from="$sup" 'NR>from && /^  fi$/{print NR; exit}')"
call="$(printf '%s\n' "$body" | grep -nE '^[[:space:]]*keychain_note([[:space:]]|$)' | head -1 | cut -d: -f1)"
launch="$(printf '%s\n' "$body" | grep -n 'say "Bringing the board up."' | head -1 | cut -d: -f1)"
[ -n "$supfi" ] && [ -n "$call" ] && [ -n "$launch" ] && [ "$supfi" -lt "$call" ] && [ "$call" -lt "$launch" ] \
  && pass "cmd_start calls it after the supervised block CLOSES and before the direct launch" \
  || fail "placement in cmd_start (supervised block ends=$supfi call=$call launch=$launch)"
grep -qE 'KOSMOS_NO_KEYCHAIN_NOTE=1 [^|]*"\$KOSMOS_HOME/bin/kosmos" start --force \|\| die' "$REPO/install/setup.sh" \
  && pass "the installer's direct start passes KOSMOS_NO_KEYCHAIN_NOTE=1 and still dies on failure" \
  || fail "the installer's start does not pass the opt-out (or lost its || die)"
grep -qE '^[[:space:]]*(start|restart)\).*keychain_note' "$K" && fail "the dispatch still calls it (would fire on a running board)" \
  || pass "the dispatch does not call it"

if [ "$fails" -eq 0 ]; then echo "test-ssh-keychain-note-2600: all arms passed"; else echo "test-ssh-keychain-note-2600: $fails failed"; exit 1; fi
