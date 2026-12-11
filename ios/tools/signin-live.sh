#!/bin/bash
# kosmos#9727: the iPhone app's sign-in conversation with the REAL Kosmos+ sign-in server, run by hand on a Mac, with no
# simulator. It compiles ios/Kosmos/SignInLogic.swift and AccountLogic.swift (the app's own request bodies, its sign-out
# request and its own reading of each answer) with ios/tools/signin-live/main.swift and walks: start, the emailed code,
# verify, the authenticator step (the account must have one), one question asked with the session it was given, the
# same question with a wrong token (which must be refused), then the app's sign-out (after which the session must be
# refused). Prints PASS, or FAIL with the step, on standard output; a run that is stopped or crashes says so too.
#
#   ios/tools/signin-live.sh --email <address> --totp <secrets-map target> [--code-cmd <path>] [--origin <https url>]
#
# Why it exists: the UI tests draw the sign-in screens on sample data, and ios/tools/ui-signin.sh (the typed walk) needs
# a simulator, which no CI job gives it. This proves the half neither covers without one: that the server accepts what
# this app sends, and that this app understands what comes back.
# What it does not prove: the screens, the keychain and the Secure Enclave key (it signs with a software key made for
# the run, as a simulator does), passkeys, a company's own sign-in, and the Allow on a computer.
#
# The account is a TEST account, never a person's, as for ui-signin.sh: its authenticator is read from the secrets map
# (secrets-map.sh value <target>) into a 0600 file in the run's own folder, which the program reads and removes as it
# starts; never the environment, the repo, a log or the command line. The emailed code comes from --code-cmd (default
# ~/.local/bin/kosmos-signin-code, or KOSMOS_SIGNIN_CODE_CMD): `<cmd> anchor` before the code is sent, and
# `<cmd> code <address> <place> <seconds>` after.
# Each run sends one real email and adds one device, left waiting for its Allow, to the test account. Its session is
# signed out at the end, and on a FAIL as well as it can be; a run stopped by a signal leaves its session. No code,
# token or key is printed.
set -u
here="$(cd "$(dirname "$0")" && pwd)"
email="" totp_target="" code_cmd="${KOSMOS_SIGNIN_CODE_CMD:-$HOME/.local/bin/kosmos-signin-code}" origin="https://login.kosmosplus.com"
while [ $# -gt 0 ]; do
  case "$1" in
    # A flag given last with no value would make `shift 2` fail and this loop never end.
    --email|--totp|--code-cmd|--origin)
      [ $# -ge 2 ] || { echo "signin-live: $1 needs a value" >&2; exit 2; }
      case "$1" in --email) email="$2" ;; --totp) totp_target="$2" ;; --code-cmd) code_cmd="$2" ;; --origin) origin="$2" ;; esac
      shift 2 ;;
    -h|--help) sed -n '2,/^[^#]/p' "$0" | grep '^#'; exit 0 ;;   # the header, however long it grows
    *) echo "signin-live: unknown argument $1" >&2; exit 2 ;;
  esac
done
case "$email" in *@*) ;; *) echo "signin-live: --email needs the test account's address" >&2; exit 2 ;; esac
case "$origin" in https://*) ;; *) echo "signin-live: --origin must be an https address" >&2; exit 2 ;; esac
[ -n "$totp_target" ] || { echo "signin-live: --totp needs the secrets-map target of the account's authenticator" >&2; exit 2; }
command -v secrets-map.sh >/dev/null || { echo "FAIL  signin-live: secrets-map.sh is not on PATH"; exit 1; }
command -v xcrun >/dev/null || { echo "FAIL  signin-live: no xcrun (the Xcode command line tools)"; exit 1; }
[ -x "$code_cmd" ] || { echo "FAIL  signin-live: no code fetcher at $code_cmd (--code-cmd)"; exit 1; }
work="$(mktemp -d)" || exit 1
child=""
# The program is stopped with this script (a TERM sent to this script alone would otherwise leave it signing in, with
# its folder gone under it), and the fetcher it may be waiting on with it; then the folder is removed.
cleanup() {
  if [ -n "$child" ]; then
    # Its own children are listed first: once it is gone they have another parent and cannot be found by it. It is
    # stopped before them, so it never sees its fetcher die and report that as a failure.
    kids="$(pgrep -P "$child" 2>/dev/null)"
    kill "$child" 2>/dev/null; wait "$child" 2>/dev/null
    # shellcheck disable=SC2086  # a list of pids
    [ -n "$kids" ] && kill $kids 2>/dev/null
    true
  fi
  rm -rf "${work:?}"
}
trap cleanup EXIT
stopped() { echo "STOPPED signin-live: stopped by a signal, no verdict"; exit "$1"; }
trap 'stopped 143' TERM; trap 'stopped 130' INT; trap 'stopped 129' HUP; trap 'stopped 131' QUIT
xcrun swiftc -Onone -o "$work/signin-live" "$here/../Kosmos/SignInLogic.swift" "$here/../Kosmos/AccountLogic.swift" "$here/signin-live/main.swift" > "$work/build.log" 2>&1 \
  || { echo "FAIL  signin-live: it did not compile; the last lines:"; tail -n 20 "$work/build.log"; exit 1; }
# The place in the inbox is taken BEFORE the code is asked for, so an older code is never read as this run's.
# Waited for, so a TERM stops a fetcher that hangs here too (it has no time limit of its own here). Only the first
# line of what it said is shown, printable characters only: its reason, not a page that might carry an address.
"$code_cmd" anchor > "$work/anchor" 2> "$work/anchor.err" &
child=$!; wait "$child"; arc=$?; child=""
anchor="$(cat "$work/anchor" 2>/dev/null)"
if [ "$arc" -ne 0 ] || [ -z "$anchor" ]; then
  echo "FAIL  signin-live: the code fetcher gave no place in the inbox ($code_cmd anchor, exit $arc); not the app's failure"
  head -n 1 "$work/anchor.err" | tr -cd '[:print:]' | head -c 200; echo
  exit 1
fi
# Written only now, after the compile and the inbox place, and removed by the program as it starts.
( umask 077; secrets-map.sh value "$totp_target" > "$work/otp" 2>/dev/null ) && [ -s "$work/otp" ] \
  || { echo "FAIL  signin-live: no authenticator for $totp_target (none filed, or filed in a form secrets-map.sh value does not hand over)"; exit 1; }
# In the background and waited for, so the traps above run when a signal arrives, not after the program ends.
SIGNIN_LIVE_ORIGIN="$origin" SIGNIN_LIVE_EMAIL="$email" SIGNIN_LIVE_CODE_CMD="$code_cmd" SIGNIN_LIVE_ANCHOR="$anchor" \
  SIGNIN_LIVE_OTP_FILE="$work/otp" SIGNIN_LIVE_WORK="$work" "$work/signin-live" &
child=$!
wait "$child"; rc=$?; child=""
# The program prints PASS and exits 0, or FAIL and exits 1. Anything else is a crash with no verdict: say so.
case "$rc" in 0|1) ;; *) echo "FAIL  signin-live: the program ended with $rc and no verdict" ;; esac
exit "$rc"
