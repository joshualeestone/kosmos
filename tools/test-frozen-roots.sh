#!/bin/bash
# The frozen-root checker, arm by arm, on synthetic fixtures.
#
# 🛑 THE ARMS THAT MATTER ARE 3 AND 4. This tool exists because two hand-written
# checks each had a blind spot the other did not, and BOTH REPORTED A CLEAN ZERO:
# one keyed on a string the fix relocated, the other assumed one line. So a test
# that only proves "it finds the obvious case" would recreate exactly the
# instrument this replaces.
set -u
FAILS=0
PASSES=0
ok()  { echo "PASS  $1"; PASSES=$((PASSES+1)); }
bad() { echo "FAIL  $1"; FAILS=$((FAILS+1)); }

TOOL="$(cd "$(dirname "$0")/.." && pwd)/tools/check-frozen-roots.js"
[ -r "$TOOL" ] || { echo "FAIL  $TOOL not found"; exit 1; }
T="$(mktemp -d "${TMPDIR:-/tmp}/test-frozen-roots.XXXXXXXXXX")"; trap 'rm -rf "$T"' EXIT

fixture() { printf '%s\n' "$2" > "$T/$1.js"; }
run() { node "$TOOL" "$T/$1.js" >"$T/out" 2>&1; echo $?; }

# ---- arm 1: a lazy arrow const must NOT be flagged (PRECISION) -------------
fixture lazy "const os = require('os');
const TRASH = () => path.join(os.homedir(), '.Trash');"
if [ "$(run lazy)" = "0" ]; then ok "a lazy arrow const is not flagged"
else bad "flagged a lazy const: the tool would fail every correct file"; fi

# ---- arm 2: the obvious frozen case IS flagged (LIVENESS) ------------------
fixture frozen "const os = require('os');
const HOME = os.homedir();"
if [ "$(run frozen)" = "1" ]; then ok "a one-line frozen const is flagged"
else bad "missed the obvious frozen const"; fi

# ---- arm 3: MULTI-LINE, the blind spot of a line-based grep ---------------
fixture multiline "const os = require('os');
const ROOT = process.env.SOMETHING
  ? path.join(process.env.SOMETHING, 'x')
  : path.join(os.homedir(), 'Library', 'Application Support');"
if [ "$(run multiline)" = "1" ]; then ok "a MULTI-LINE frozen const is flagged"
else bad "missed a multi-line declaration -- this is store.js and SUPPORT_DIR"; fi

# ---- arm 4: INDIRECTION, the blind spot created by the fix itself ---------
# A const that reaches os.homedir() only through a helper. A check keyed on the
# literal `os.homedir()` inside the const goes blind here, which is exactly what
# happened when the sweep moved the call behind homeDir().
fixture indirect "const os = require('os');
function homeDir() { return process.env.AW_HOME || os.homedir(); }
const WORKERS = path.join(homeDir(), 'work', 'workers');"
if [ "$(run indirect)" = "1" ]; then ok "a const frozen VIA A HELPER is flagged"
else bad "missed indirection -- the fix relocates the string and the check goes blind"; fi

# ---- arm 4b: INDIRECTION THROUGH AN ARROW resolver (#1752) -----------------
# The same as arm 4, but the resolver is `const home = () =>` rather than
# `function home(`. A `function NAME(` scan is blind to it, so a const calling
# it froze a root undetected. This is #1752's third blind spot; the arrow form
# of tokendoor's factory-and-Map shape was invisible to both prior instruments.
fixture indirect_arrow "const os = require('os');
const home = () => process.env.AW_HOME || os.homedir();
const WORKERS = path.join(home(), 'work', 'workers');"
if [ "$(run indirect_arrow)" = "1" ]; then ok "a const frozen via an ARROW resolver is flagged (#1752)"
else bad "missed an arrow resolver -- a const = () => os.homedir() the eager const calls is invisible"; fi

# ---- arm 4c: a BLOCK-BODY arrow resolver (#1752 iter 2) --------------------
# The blind spot the single-expression arm above dodges: when the arrow has a
# BLOCK body, the source call is after the first `;` (the first statement), and
# a body captured to the first `;` truncates it away. The full block must be
# read, exactly as a `function NAME(` body is.
# MULTI-LINE on purpose: the source call is on a LATER line than the first `;`,
# so a body captured to the first `;` truncates before it. A one-line block
# would end in `;` and be captured whole, dodging the very hole this pins.
fixture arrow_block "const os = require('os');
const home = () => {
  const base = process.env.AW_HOME;
  return base || os.homedir();
};
const CONFIG = path.join(home(), 'config.json');"
if [ "$(run arrow_block)" = "1" ]; then ok "a const frozen via a BLOCK-BODY arrow resolver is flagged (#1752)"
else bad "missed a block-body arrow -- the source call after the first ; was truncated"; fi

# ---- arm 4d: a REVERSE-DECLARED chain 3 deep (#1752 iter 2) ----------------
# A fixed round count silently misses a chain declared in reverse: each round
# propagates one resolver level, so a 3-deep reverse chain needs 3. A fixpoint
# closure catches it; a 2-round cap does not.
fixture reverse_chain "const os = require('os');
const c = () => path.dirname(b());
const b = () => path.dirname(a());
const a = () => os.homedir();
const FROZEN = path.join(c(), 'x');"
if [ "$(run reverse_chain)" = "1" ]; then ok "a REVERSE-declared 3-deep resolver chain is flagged (#1752)"
else bad "missed a reverse 3-deep chain -- the closure gave up before reaching the source"; fi

# ---- arm 4e: an INDENTED closing brace must not OVER-CAPTURE (#1752 iter 3) -
# PRECISION, the PR-blocking direction. A lazy helper whose `}` is indented must
# end at its own brace, not sweep in the next module-level source const. If it
# over-captures, the helper is wrongly a resolver and its eager CALLER is falsely
# flagged. Here `make` returns no root; only `SEP` (a real frozen const) should
# be flagged, never `CALLER`.
fixture indented_fp "const os = require('os');
const make = () => {
    return 'plain';
  };
const SEP = os.homedir();
const CALLER = make();"
run indented_fp >/dev/null
if grep -q 'CALLER' "$T/out"; then bad "an indented-brace helper over-captured -- CALLER falsely flagged (gate reds a legit file)"
else ok "an indented closing brace does not over-capture into a false positive (#1752)"; fi

# ---- arm 4f: a function-EXPRESSION with a DEFAULT PARAM is caught (#1752) --
# `const f = function (x = 5) { ... }` -- the `=` of the default param must not
# be mistaken for the end of the function head and truncate the block body.
fixture fnexpr_default "const os = require('os');
const home = function (x = 5) {
  const b = x;
  return b || os.homedir();
};
const CONFIG = path.join(home(), 'config.json');"
if [ "$(run fnexpr_default)" = "1" ]; then ok "a function-expression resolver with a default param is flagged (#1752)"
else bad "missed a function-expression with a default param -- the head was mis-parsed and the body truncated"; fi

# ---- arm 4g: a DESTRUCTURING param on a WRAPPED expression arrow (#1752) ---
# The param's `{ }` balances on the head line; without a paren-depth guard the
# body-brace balance fires on the param and the wrapped body (with the root) is
# truncated -> a FALSE NEGATIVE on an ordinary options-object helper.
fixture destructure_param "const os = require('os');
const resolveDir = ({ profile }) =>
  path.join(os.homedir(), '.app', profile);
const PROFILE_DIR = resolveDir({ profile: 'default' });"
if [ "$(run destructure_param)" = "1" ]; then ok "a destructuring-param wrapped-arrow resolver is flagged (#1752)"
else bad "missed a destructuring-param arrow -- the param brace ended the capture before the body"; fi

# ---- arm 5: a const with no root at all must not be flagged ---------------
fixture inert "const NAME = 'kosmos';
const N = 3;"
if [ "$(run inert)" = "0" ]; then ok "an unrelated const is not flagged"
else bad "flagged a const that resolves no root"; fi

# ---- arm 5b: a statement ends at a `;` with a TRAILING COMMENT (kosmos#9592) ----
# engine/win32job.js: `const FOLDER_MEMO = { ... };   // note` sat above `function
# folderRows() {`, which reaches the home folder at CALL time. Keyed on `;` at the very
# end of the line, the reader ran on into that function and flagged the plain literal.
fixture trailing_comment "const os = require('os');
const MEMO = { at: null, world: null };   // kosmos#8417: a note with a ; in it
function rows() {
  return os.homedir();
}"
if [ "$(run trailing_comment)" = "0" ]; then ok "a plain literal with a trailing comment, above a resolver, is not flagged (#9592)"
else bad "flagged a plain literal: the reader ran past its statement's end into the next function (#9592)"; fi
# CONTROL: a const whose OWN initializer calls that resolver, with the same trailing comment, is still flagged.
fixture trailing_comment_frozen "const os = require('os');
function rows() {
  return os.homedir();
}
const HOME = rows();   // kosmos#8417: a note"
if [ "$(run trailing_comment_frozen)" = "1" ]; then ok "CONTROL: a frozen const with a trailing comment is still flagged (#9592)"
else bad "missed a frozen const with a trailing comment: the fix stopped too early"; fi
# The trailing comment is not part of the initializer: a comment that NAMES a root does not flag.
fixture comment_names_root "const os = require('os');
const N = 3;   // unlike os.homedir(), this resolves nothing"
if [ "$(run comment_names_root)" = "0" ]; then ok "a root named only in a trailing comment is not flagged (#9592)"
else bad "a trailing comment was read as the initializer (#9592)"; fi
# A `;` inside a string, with code after it, does not end the statement.
fixture semicolon_in_string "const os = require('os');
const LABEL = 'a;b' + os.homedir();"
if [ "$(run semicolon_in_string)" = "1" ]; then ok "a ; inside a string does not end the statement early (#9592)"
else bad "a ; inside a string ended the statement and hid the root after it (#9592)"; fi

# A `//` inside a string before the real end does not end the statement either: a leftmost match would stop
# at the string's `;` here and miss the root after it.
fixture slashes_in_string "const os = require('os');
const HOME = 'x; //' + os.homedir();
const URL_HOME = 'http://x; //y' + os.homedir();"
run slashes_in_string >/dev/null
if grep -q 'const HOME ' "$T/out" && grep -q 'const URL_HOME ' "$T/out"; then ok "a ; and // inside a string do not hide the root after them (#9592)"
else bad "a string holding ; // ended the statement early and hid a root (#9592)"; fi
# A block comment opened after the `;` and closed on a later line is a comment, not more initializer.
fixture block_comment_after "const os = require('os');
const V = { a: 1 };  /* a note that
   goes on */
function r() { return os.homedir(); }"
if [ "$(run block_comment_after)" = "0" ]; then ok "a block comment opened after the ; is not read as initializer (#9592)"
else bad "a multi-line block comment after the ; let the reader run on into the next function (#9592)"; fi

# an inner `;` of a function body inside the initializer is not the declaration's end.
fixture iife_inner_comment "const os = require('os');
const ROOT = (function () {
  const base = process.env.X;  // seam
  return base || os.homedir();
})();"
if [ "$(run iife_inner_comment)" = "1" ]; then ok "an eager IIFE whose inner line ends in ; // note is still flagged (#9592)"
else bad "an inner ; with a comment ended the declaration inside its function body and hid the root (#9592)"; fi
# code after a block comment that closes on the line is not a trailing comment.
fixture code_after_block "const os = require('os');
const A = 'x'; /* c */ + os.homedir()"
if [ "$(run code_after_block)" = "1" ]; then ok "code after a closed block comment is still read (#9592)"
else bad "a closed block comment followed by code was read as the statement's end (#9592)"; fi
# a bracket inside a string (an ANSI escape) does not hold the declaration open into the next lines.
fixture ansi_string "const os = require('os');
const RULE = '\x1b[38;5;244m' + 'x';
function r() { return os.homedir(); }"
if [ "$(run ansi_string)" = "0" ]; then ok "a [ inside a string does not hold the declaration open (#9592)"
else bad "an ANSI escape's [ kept the declaration open into the next function (#9592)"; fi

# a quote inside a regex literal or a block comment makes the bracket count untrustworthy; the old
# rule decides that declaration, so it never runs on into the next function.
fixture regex_quote "const os = require('os');
const QUOTES = /['\"]/g;
function r() { return os.homedir(); }"
if [ "$(run regex_quote)" = "0" ]; then ok "a regex holding a quote does not hold the declaration open (#9592)"
else bad "a quote inside a regex kept the declaration open into the next function (#9592)"; fi
fixture comment_apostrophe "const os = require('os');
const OPTS = { a: 1, /* don't */ b: 2 };
function r() { return os.homedir(); }"
if [ "$(run comment_apostrophe)" = "0" ]; then ok "an apostrophe in a block comment does not hold the declaration open (#9592)"
else bad "an apostrophe in a block comment kept the declaration open (#9592)"; fi
# a template literal that continues onto the next line is not ended by a ; // inside it.
fixture template_span "const os = require('os');
const HELP = \`usage: run; // see docs
home is \${os.homedir()}\`;"
if [ "$(run template_span)" = "1" ]; then ok "a ; // inside a multi-line template does not end it (#9592)"
else bad "a ; // inside a multi-line template ended the declaration and hid the root (#9592)"; fi
# a bracket inside a trailing line comment does not count.
fixture bracket_in_comment "const os = require('os');
const V = { a: 1 };  // (see below
function r() { return os.homedir(); }"
if [ "$(run bracket_in_comment)" = "0" ]; then ok "a bracket inside a trailing comment does not count (#9592)"
else bad "a bracket inside a trailing comment held the declaration open (#9592)"; fi

# The first line's own `; // note` is not the end while its brackets are open.
fixture first_line_open "const os = require('os');
const ROOT = (function () { const b = process.env.X;  // seam
  return b || os.homedir(); })();"
if [ "$(run first_line_open)" = "1" ]; then ok "a ; // note on the first line, inside open brackets, is not the end (#9592)"
else bad "the first line's inner ; ended the declaration inside its brackets and hid the root (#9592)"; fi
# A regex ending in an escaped slash (\//) is not a comment: the count falls back to the old rule.
fixture regex_escaped_slash "const os = require('os');
const A = /^a:\\/\\//.test(process.env.X) || (function () {
  const b = process.env.Y;  // seam
  return os.homedir();
})();"
if [ "$(run regex_escaped_slash)" = "1" ]; then ok "a regex ending in an escaped slash does not hide the root after it (#9592)"
else bad "the end of a regex /...\\//, read as a comment, hid a root main catches (#9592)"; fi

# A `; //` inside a string, continued by concatenation, is not the end.
fixture string_concat "const os = require('os');
const HELP = 'usage: run; // see docs ' +
  os.homedir();
const L = 'x; // y' + os.homedir()"
run string_concat >/dev/null
if grep -q 'const HELP ' "$T/out" && grep -q 'const L ' "$T/out"; then ok "a ; // inside a string does not end the declaration (#9592)"
else bad "a ; // inside a string ended the declaration and hid a root (#9592)"; fi
# Stray closers in a block comment or a regex do not let an inner ; end an IIFE early.
fixture stray_closers "const os = require('os');
const A = x || (function () { /* see a) and b) */
  const b = process.env.Y;  // seam
  return os.homedir();
})();
const B = /[)\\]]/.test(process.env.X) || (function () {
  const b = process.env.Y;  // seam
  return os.homedir();
})();"
run stray_closers >/dev/null
if grep -q 'const A ' "$T/out" && grep -q 'const B ' "$T/out"; then ok "stray closers in a comment or regex do not hide an IIFE's root (#9592)"
else bad "a stray closer let an inner ; end an IIFE and hid its root (#9592)"; fi
# A // inside a regex class is not read as a comment that runs the declaration on.
fixture regex_class_slashes "const os = require('os');
const RE = /[//]/;
x = s.replace(/\\]/g, '') + os.homedir();"
run regex_class_slashes >/dev/null
if grep -q 'const RE ' "$T/out"; then bad "a // inside a regex class ran the declaration on into the next statement (#9592)"
else ok "a // inside a regex class does not run the declaration on (#9592)"; fi

# A regex on the first line leaves it to the old rule: its quote or stray closers cannot fool the reader.
fixture regex_quote_first "const os = require('os');
const A = /'/.test(s) ? 'a' : 'b; // c' + os.homedir();
const C = (function () { const r = /[)}]/; const b = z;  // seam
  return os.homedir();
})();"
run regex_quote_first >/dev/null
if grep -q 'const A ' "$T/out" && grep -q 'const C ' "$T/out"; then ok "a regex on the first line is left to the old rule (#9592)"
else bad "a regex's quote or stray closers made the first line read as a whole statement and hid a root (#9592)"; fi
# A template literal on the first line leaves it to the old rule: a backtick inside ${ } is not read.
fixture template_interp "const os = require('os');
const A = \`\${'\`; // '}\${os.homedir()}\`;
const B = \`\${\`x; // \`}\${os.homedir()}\`;"
run template_interp >/dev/null
if grep -q 'const A ' "$T/out" && grep -q 'const B ' "$T/out"; then ok "a template literal on the first line is left to the old rule (#9592)"
else bad "a backtick inside a template's \${ } hid a root main catches (#9592)"; fi
# Stray closers in regexes on the first line do not balance a real opener and end the line early.
fixture balanced_by_strays "const os = require('os');
const A = /[)]/.test(x) || /[)]/.test(y) || (function () { const b = z;  // seam
  return os.homedir();
})();"
if [ "$(run balanced_by_strays)" = "1" ]; then ok "stray closers balancing a real opener do not end the first line early (#9592)"
else bad "two stray closers balanced an open IIFE to zero and its inner ; ended the declaration (#9592)"; fi

# ---- arm 6: it must TERMINATE ---------------------------------------------
# The first version of this checker hung for over two minutes on a 2600-line
# file: `(?:[^;]|\n)*?` where `[^;]` already matches a newline backtracks
# exponentially. A checker that never returns is worse than the defect.
LARGE="$T/large.js"; : > "$LARGE"
for i in $(seq 1 400); do printf 'const V%s = someCall(a, b, c);\n' "$i" >> "$LARGE"; done
printf 'const HOME = os.homedir();\n' >> "$LARGE"
START=$(date +%s)
node "$TOOL" "$LARGE" >/dev/null 2>&1
ELAPSED=$(( $(date +%s) - START ))
if [ "$ELAPSED" -lt 10 ]; then ok "terminates on a large file (${ELAPSED}s)"
else bad "took ${ELAPSED}s on 400 lines -- pathological backtracking is back"; fi

echo
if [ "$FAILS" -eq 0 ]; then echo "ALL PASS ($PASSES checks)"; else echo "$FAILS FAILED"; fi
exit "$FAILS"
