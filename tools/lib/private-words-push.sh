#!/bin/bash
# kosmos#10866: before a push to this public repo, look for an entry of the private word list in what the push sends
# for the first time: the lines its new commits add, their messages, the paths they add or change, their author and
# committer names and emails, the messages and taggers of pushed annotated tags, and the pushed ref names. The second
# half of kosmos-relay#996: the fleet's gh wrapper checks issues, pull requests and comments, and never sees `git push`.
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
# FLEET_PRIVATE_WORDS_LOG (the bypass log). Pointing them elsewhere on purpose skips the check, as --no-verify does;
# the hook guards against a slip, not against the person pushing.
#
# kosmos_private_words_push <remote> reads the pushed refs on stdin, as git gives them to pre-push:
#   <local ref> <local sha> <remote ref> <remote sha>
# and returns 10 to refuse the push, 0 to let it go; the hook reads any other status as a check that stopped.
# Call it only inside a subshell: it sets EXIT, INT and TERM traps and defines _kpwp_ helpers.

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
  # The scratch folder holds the texts the matcher reads. The hook runs this in a subshell, so these traps end with it
  # and remove the folder on every way out, an interrupt included.
  _kpwp_d=$d   # a global: the EXIT trap runs after this function's locals are gone
  trap 'rm -rf "${_kpwp_d:-}"' EXIT
  trap 'exit 130' INT TERM
  : > "$d/commits"; : > "$d/names"; : > "$d/tags"
  local zero=0000000000000000000000000000000000000000 lref lsha rref rsha c n t gitfail=0
  # The commits this push sends for the first time: those not on the remote's tracking refs. A remote with none (a
  # URL, or a remote never fetched) is measured against origin's, and with no origin either, against every remote's;
  # without that, a push to an unfetched remote would read the whole history.
  local not="--remotes"
  if [ -n "$(git for-each-ref --count=1 "refs/remotes/$remote/" 2>/dev/null)" ]; then not="--remotes=$remote"
  elif [ -n "$(git for-each-ref --count=1 refs/remotes/origin/ 2>/dev/null)" ]; then not="--remotes=origin"
  elif [ -z "$(git for-each-ref --count=1 refs/remotes/ 2>/dev/null)" ]; then
    cat > /dev/null; rm -rf "$d"
    echo "$p: this clone has no remote-tracking refs to measure the push against: this push was NOT checked for private words." >&2
    return 0
  fi
  while read -r lref lsha rref rsha; do
    [ -n "${lsha:-}" ] && [ "$lsha" != "$zero" ] || continue          # a delete sends nothing
    n=${rref#refs/heads/}; n=${n#refs/tags/}
    printf '%s\n' "$n" >> "$d/names"
    # A tag of a tag sends both tag objects: record each one.
    t=$lsha
    while [ "$(git cat-file -t "$t" 2>/dev/null)" = tag ]; do
      printf '%s\n' "$t" >> "$d/tags"
      t=$(git cat-file tag "$t" 2>/dev/null | sed -n '1s/^object //p')
      [ -n "$t" ] || break
    done
    c=$(git rev-parse -q --verify "$lsha^{commit}" 2>/dev/null) || continue
    if [ -n "${rsha:-}" ] && [ "$rsha" != "$zero" ] && git rev-parse -q --verify "$rsha^{commit}" >/dev/null 2>&1; then
      git rev-list "$c" "^$rsha" --not "$not" >> "$d/commits" 2>/dev/null || gitfail=1
    else
      git rev-list "$c" --not "$not" >> "$d/commits" 2>/dev/null || gitfail=1
    fi
  done
  sort -u "$d/commits" -o "$d/commits"

  # The texts. Every marker line is "@@<kind> <hex>", which holds no word.
  #   msgs   each new commit's message
  #   tagmsg each pushed annotated tag's message
  #   paths  one line per file each new commit touches (blank for a deleted one), from git's -z listing, so a name
  #          git would quote is read as it is; files lists "<commit> <status>" for the same line number
  #   added  each line the commits add; map gives "<file line in paths> <line in that file> <commit>" for the same line
  : > "$d/msgs"; : > "$d/who"; : > "$d/tagmsg"; : > "$d/added"; : > "$d/map"; : > "$d/paths"; : > "$d/files"; : > "$d/unplaced"
  while IFS= read -r t; do
    printf '@@tag %s\n' "${t:0:10}" >> "$d/tagmsg"
    git cat-file tag "$t" 2>/dev/null | sed '1,/^$/d' >> "$d/tagmsg"
    git cat-file tag "$t" 2>/dev/null | sed -n 's/^tagger //p' >> "$d/who"
  done < "$d/tags"
  local st fname old base hc nf merges=0
  if [ -s "$d/commits" ]; then
    git log --no-walk=unsorted --stdin --format='@@commit %h%n%B' < "$d/commits" > "$d/msgs" 2>/dev/null || gitfail=1
    git log --no-walk=unsorted --stdin --format='%an <%ae>%n%cn <%ce>' < "$d/commits" >> "$d/who" 2>/dev/null || gitfail=1
    while IFS= read -r c; do
      base=$(wc -l < "$d/paths" | tr -d ' '); nf=0
      git diff-tree -r -z --root --no-commit-id --name-status -M "$c" > "$d/z" 2>/dev/null || gitfail=1
      git diff-tree -r --root --no-commit-id -p -U0 -M --no-color --no-ext-diff "$c" > "$d/patch" 2>/dev/null || gitfail=1
      while IFS= read -r -d '' st; do
        case "$st" in
          R*|C*) IFS= read -r -d '' old; IFS= read -r -d '' fname ;;
          *) IFS= read -r -d '' fname ;;
        esac
        nf=$((nf + 1))
        case "$st" in D*) fname='' ;; esac
        printf '%s' "$fname" | tr '\n\r' '  ' >> "$d/paths"; printf '\n' >> "$d/paths"
        printf '%s %s\n' "${c:0:10}" "${st:0:1}" >> "$d/files"
      done < "$d/z"
      # The same diff as a patch, in the same file order: the k-th "diff --git" header is file base+k. Content lines
      # always start with +, - or a space, so a line starting "diff --git " is always a header. Binary files, empty
      # files and mode changes add no lines. A merge commit shows no diff (its own resolution is not read).
      # Bytes, not characters: a file that is not UTF-8 would stop awk in a UTF-8 locale and cut the text short.
      hc=$(LC_ALL=C PW_A="$d/added" PW_M="$d/map" awk -v base="$base" -v cm="${c:0:10}" '
            /^diff --git / { k++; hdr = 1; next }
            hdr && /^@@ / { hdr = 0 }
            hdr { next }
            /^@@ / { split($3, a, ","); ln = substr(a[1], 2) + 0; next }
            /^\+/ { print substr($0, 2) >> ENVIRON["PW_A"]; print (base + k) " " ln " " cm >> ENVIRON["PW_M"]; ln++; next }
            END { print k + 0 }' "$d/patch") || gitfail=1
      case "$hc" in ''|*[!0-9]*) gitfail=1 ;; esac
      # If the two listings disagree, the commit's lines are still read, but their file is never named.
      [ "$hc" = "$nf" ] || printf '%s\n' "${c:0:10}" >> "$d/unplaced"
      [ -n "$(git rev-parse -q --verify "$c^2" 2>/dev/null)" ] && merges=$((merges + 1))
    done < "$d/commits"
  fi

  if [ "$gitfail" != 0 ]; then
    echo "$p: git could not read what this push sends: this push was NOT checked for private words." >&2
    rm -rf "$d"; return 0
  fi
  [ "$merges" = 0 ] || echo "$p: $merges merge commit(s) in this push: the lines a merge itself writes (its conflict resolution) are not checked." >&2
  local out rc
  out=$(bash "$tool" scan added "$d/added" message "$d/msgs" identity "$d/who" tagmessage "$d/tagmsg" path "$d/paths" name "$d/names" 2>"$d/err"); rc=$?
  case "$rc" in
    0) rm -rf "$d"; return 0 ;;
    3) ;;
    4) echo "$p: the private word list cannot be used: this push was NOT checked for private words." >&2
       rm -rf "$d"; return 0 ;;
    *) echo "$p: the private word check failed ($rc): this push was NOT checked for private words." >&2
       rm -rf "$d"; return 0 ;;
  esac
  printf '%s\n' "$out" > "$d/hits"

  # The matcher also reads each text with escapes and entities decoded, and counts lines in that copy, so a line
  # number can point past the hit. Each place is therefore confirmed by scanning that one line or that one message
  # alone; a hit that cannot be confirmed is still refused, without a place.
  _kpwp_confirm() {   # _kpwp_confirm <row> <file>: the matcher finds this row in this one text
    bash "$tool" scan one "$2" > "$d/one.out" 2>/dev/null < /dev/null
    awk -v r="$1" '$4 == r { f = 1 } END { exit f ? 0 : 1 }' "$d/one.out"
  }
  local hit name line row m g fline fl commit mcommit status where prc
  : > "$d/where"
  while read -r hit name line row; do
    [ "$hit" = hit ] || continue
    where=""
    case "$name" in
      added)
        m=$(sed -n "${line}p" "$d/map")
        sed -n "${line}p" "$d/added" > "$d/one"
        if [ -n "$m" ] && _kpwp_confirm "$row" "$d/one"; then
          g=${m%% *}; fline=${m#* }; mcommit=${fline#* }; fline=${fline%% *}
          fl=$(sed -n "${g}p" "$d/files"); commit=${fl%% *}; status=${fl#* }
          # The file line belongs to the line's own commit only when that commit's two listings agree; otherwise
          # it can point into another commit's files, so no path is named.
          [ "$commit" = "$mcommit" ] || commit=""
          # The path is printed only if a scan of that one path finds nothing (a path hit's line number can be shifted
          # by the decoded copy, so the hit list alone cannot say which path held it).
          sed -n "${g}p" "$d/paths" > "$d/onepath"
          bash "$tool" scan one "$d/onepath" > /dev/null 2>&1 < /dev/null; prc=$?
          if [ -z "$commit" ] || [ "$prc" != 0 ] || grep -qx "$commit" "$d/unplaced"; then
            where="a line added in commit $mcommit, in a file this message does not name"
          else
            # Control characters are shown as ? so a file name cannot move the terminal.
            fl=$(sed -n "${g}p" "$d/paths"); fl=$(printf '%s' "$fl" | tr '\000-\037\177' '?')
            where="$fl, line $fline (added in commit $commit)"
          fi
        else where="a line this push adds (its place could not be confirmed)"; fi ;;
      message)
        commit=$(awk -v n="$line" 'NR <= n && /^@@commit / { c = $2 } NR == n { print c; exit }' "$d/msgs")
        if [ -n "$commit" ] && git log -1 --format=%B "$commit" > "$d/one" 2>/dev/null && _kpwp_confirm "$row" "$d/one"; then
          where="the message of commit $commit"
        else where="a commit message in this push (its place could not be confirmed)"; fi ;;
      tagmessage) where="the message of a pushed annotated tag" ;;
      identity) where="an author, committer or tagger name or email in this push" ;;
      path) where="the path of a file this push adds or changes" ;;
      name) where="the name of a pushed branch or tag" ;;
      *) where="the $name text" ;;
    esac
    printf '%s\t%s\n' "$where" "$row" >> "$d/where"
  done < "$d/hits"
  # An unconfirmed place is dropped when the same row was placed elsewhere (it is that hit, counted in a decoded copy).
  awk -F '\t' 'NR == FNR { if ($1 !~ /could not be confirmed/) placed[$2] = 1; next }
                !($1 ~ /could not be confirmed/ && placed[$2])' "$d/where" "$d/where" | sort -u > "$d/where2"
  mv "$d/where2" "$d/where"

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
    if PW_T="$now" PW_W="$why" awk -F '\t' '{ printf "%s git push: %s, row %s passed: %s\n", ENVIRON["PW_T"], $1, $2, ENVIRON["PW_W"] }' "$d/where" >> "$log" 2>/dev/null; then
      echo "$p: FLEET_PRIVATE_WORDS_OK given: let through with $(wc -l < "$d/where" | tr -d ' ') hit(s), logged in $log." >&2
      rm -rf "$d"; return 0
    fi
    # A bypass that leaves no record is not allowed.
    echo "$p: refused: FLEET_PRIVATE_WORDS_OK was given, but the bypass could not be written to its log ($log)." >&2
    rm -rf "$d"; return 10
  fi
  while IFS="$(printf '\t')" read -r where row; do
    echo "$p: refused: $where holds entry $row of the private word list ($list)." >&2
  done < "$d/where"
  echo "    This repo is public. Write general words in its place, amend or rebase, and push again." >&2
  echo "    If the line is in someone else's commit that is already on $remote, this clone may not have fetched it:" >&2
  echo "    run git fetch $remote and push again." >&2
  if [ -n "$why" ]; then echo "    FLEET_PRIVATE_WORDS_OK is set, but a reason needs at least 10 characters." >&2
  else echo "    If the word is used in another sense here, push again with FLEET_PRIVATE_WORDS_OK=\"<why>\" (it is logged)." >&2; fi
  rm -rf "$d"
  return 10
}
