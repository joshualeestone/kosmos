#!/bin/bash
# kosmos#10866: before a push to this public repo, look for an entry of the private word list in what the push sends
# for the first time: the lines its new commits add, their messages, the paths they change, and the pushed ref's name.
# The second half of kosmos-relay#996: the fleet's gh wrapper checks issues, pull requests and comments, and never
# sees `git push`.
#
# The matcher is the fleet's own (Josh-Brain Tools/fleet/fleet-private-words.sh, installed in ~/.local/bin), so the
# hook and the wrapper ask the same question the same way. It prints `hit <name> <line> <row>` and never the entry;
# this file never prints one either, and never prints a path or ref name that holds one.
#   exit 0 of the matcher: no hit · 3: a hit · 4: the list cannot be used · anything else: the check failed.
# A push is let through, with a warning that it was NOT checked, when the matcher is not installed, the list cannot
# be used, or the check fails: the same rule as the wrapper.
#
# Skip once, with a reason that is logged: FLEET_PRIVATE_WORDS_OK="<why, at least 10 characters>" git push ...
# Seams for tests: FLEET_PRIVATE_WORDS_TOOL (the matcher), FLEET_PRIVATE_WORDS (the list, read by the matcher),
# FLEET_PRIVATE_WORDS_LOG (the bypass log).
#
# kosmos_private_words_push <remote> reads the pushed refs on stdin, as git gives them to pre-push:
#   <local ref> <local sha> <remote ref> <remote sha>
# and returns 1 to refuse the push, 0 to let it go.

kosmos_private_words_push() {
  local remote="${1:-origin}"
  local tool="${FLEET_PRIVATE_WORDS_TOOL:-$HOME/.local/bin/fleet-private-words.sh}"
  local list="${FLEET_PRIVATE_WORDS:-$HOME/.config/kosmos-private/words}"
  local p="pre-push (#10866)"
  if [ ! -f "$tool" ]; then
    cat > /dev/null
    echo "$p: the private word check ($tool) is not installed: this push was NOT checked for private words." >&2
    return 0
  fi
  local d
  d=$(mktemp -d "${TMPDIR:-/tmp}/privpush-10866.XXXXXXXXXX") || {
    cat > /dev/null
    echo "$p: could not make a scratch folder: this push was NOT checked for private words." >&2
    return 0
  }
  : > "$d/commits"; : > "$d/names"
  local zero=0000000000000000000000000000000000000000 lref lsha rref rsha c n
  # The commits this push sends for the first time: those not already on the remote. A remote given as a URL has no
  # remote-tracking refs, so every remote's are excluded instead.
  local not="--remotes=$remote"
  git remote get-url "$remote" >/dev/null 2>&1 || not="--remotes"
  while read -r lref lsha rref rsha; do
    [ -n "${lsha:-}" ] && [ "$lsha" != "$zero" ] || continue          # a delete sends nothing
    n=${rref#refs/heads/}; n=${n#refs/tags/}
    printf '%s\n' "$n" >> "$d/names"
    c=$(git rev-parse -q --verify "$lsha^{commit}" 2>/dev/null) || continue
    if [ -n "${rsha:-}" ] && [ "$rsha" != "$zero" ] && git rev-parse -q --verify "$rsha^{commit}" >/dev/null 2>&1; then
      git rev-list "$c" "^$rsha" --not "$not" >> "$d/commits" 2>/dev/null
    else
      git rev-list "$c" --not "$not" >> "$d/commits" 2>/dev/null
    fi
  done
  sort -u "$d/commits" -o "$d/commits"

  # Messages, one block per commit behind a marker line (a sha is never a word, so the marker holds no entry).
  : > "$d/msgs"; : > "$d/added"; : > "$d/map"; : > "$d/paths"
  if [ -s "$d/commits" ]; then
    git log --no-walk=unsorted --stdin --format='@@commit %h%n%B' < "$d/commits" > "$d/msgs" 2>/dev/null
    # The added lines: each new line of each commit's diff, with "<commit> <line> <path>" for it in map (same line
    # number), so a hit can say where it is. Binary files add no lines, so they are skipped. Merge commits show no
    # diff here (a merge's own resolution is not read).
    git -c core.quotePath=false log --no-walk=unsorted --stdin -p -U0 --no-color --no-ext-diff --format='@@commit %h' \
        < "$d/commits" 2>/dev/null \
      | awk -v A="$d/added" -v M="$d/map" -v P="$d/paths" '
          /^@@commit / { c = $2; hdr = 0; next }
          /^diff --git / { hdr = 1; path = ""; next }
          hdr && /^\+\+\+ / { s = substr($0, 5); if (s == "/dev/null") path = ""; else { sub(/^b\//, "", s); path = s; if (!(s in seen)) { seen[s] = 1; print s > P } } next }
          hdr && /^@@ / { hdr = 0 }
          !hdr && /^@@ / { split($3, a, ","); ln = substr(a[1], 2) + 0; next }
          hdr { next }
          /^\+/ { if (path != "") { print substr($0, 2) > A; print c " " ln " " path > M }; ln++; next }
        '
  fi

  local out rc
  out=$(bash "$tool" scan added "$d/added" message "$d/msgs" path "$d/paths" name "$d/names" 2>"$d/err"); rc=$?
  case "$rc" in
    0) rm -rf "$d"; return 0 ;;
    3) ;;
    4) echo "$p: $(sed 's/^fleet-private-words: //' "$d/err" | head -1): this push was NOT checked for private words." >&2
       rm -rf "$d"; return 0 ;;
    *) echo "$p: the private word check failed ($rc): this push was NOT checked for private words." >&2
       rm -rf "$d"; return 0 ;;
  esac

  # Paths that hold an entry are never printed: a hit inside one is reported without its path.
  local hitpaths
  hitpaths=$(printf '%s\n' "$out" | awk '$2 == "path" { print $3 }')
  local where hit name line row m commit fline hitfile pline nl inpath
  : > "$d/where"
  while IFS= read -r hit; do
    [ -n "$hit" ] || continue
    set -- $hit; name=$2; line=$3; row=$4
    case "$name" in
      added)
        m=$(sed -n "${line}p" "$d/map"); commit=${m%% *}; m=${m#* }; fline=${m%% *}; hitfile=${m#* }
        pline=$(awk -v s="$hitfile" '$0 == s { print NR; exit }' "$d/paths")
        nl='
'
        case "$nl$hitpaths$nl" in *"$nl${pline:-x}$nl"*) inpath=1 ;; *) inpath=0 ;; esac
        if [ "$inpath" = 1 ]; then where="a line added in commit $commit, in a file whose path holds a listed entry too"
        else where="$hitfile, line $fline (added in commit $commit)"; fi ;;
      message)
        commit=$(awk -v n="$line" 'NR <= n && /^@@commit / { c = $2 } NR == n { print c; exit }' "$d/msgs")
        where="the message of commit $commit" ;;
      path) where="the path of a changed file" ;;
      name) where="the name of a pushed branch or tag" ;;
      *) where="the $name text, line $line" ;;
    esac
    printf '%s\t%s\n' "$where" "$row" >> "$d/where"
  done <<< "$out"

  local why="${FLEET_PRIVATE_WORDS_OK:-}" trimmed
  trimmed=$(printf '%s' "$why" | tr -d '[:space:]')
  if [ "${#trimmed}" -ge 10 ]; then
    # The reason is kept only if it holds no listed entry itself.
    printf '%s\n' "$why" > "$d/why"
    bash "$tool" scan reason "$d/why" >/dev/null 2>&1 || why='(a reason that holds a listed entry; not kept)'
    why=$(printf '%s' "$why" | tr '\n\r' '  ')
    local log="${FLEET_PRIVATE_WORDS_LOG:-$HOME/.local/log/fleet-private-words.log}" now
    now=$(date '+%F %T')
    (umask 077; mkdir -p "$(dirname "$log")" 2>/dev/null; : >> "$log") 2>/dev/null
    if awk -F '\t' -v t="$now" -v w="$why" '{ printf "%s git push: %s, row %s passed: %s\n", t, $1, $2, w }' "$d/where" >> "$log" 2>/dev/null; then
      echo "$p: FLEET_PRIVATE_WORDS_OK given: let through with $(wc -l < "$d/where" | tr -d ' ') hit(s), logged in $log." >&2
      rm -rf "$d"; return 0
    fi
    # A bypass that leaves no record is not allowed.
    echo "$p: refused: FLEET_PRIVATE_WORDS_OK was given, but the bypass could not be written to its log ($log)." >&2
    rm -rf "$d"; return 1
  fi
  while IFS="$(printf '\t')" read -r where row; do
    echo "$p: refused: $where holds entry $row of the private word list ($list)." >&2
  done < "$d/where"
  echo "    This repo is public. Write general words in its place, amend or rebase, and push again." >&2
  if [ -n "$why" ]; then echo "    FLEET_PRIVATE_WORDS_OK is set, but a reason needs at least 10 characters." >&2
  else echo "    If the word is used in another sense here, push again with FLEET_PRIVATE_WORDS_OK=\"<why>\" (it is logged)." >&2; fi
  rm -rf "$d"
  return 1
}
