'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #1732 -- make the Windows-hostile-assumption CLASS visible on an all-macOS fleet.
 *
 * ============================================================================
 * WHY THIS TEST EXISTS, AND WHY IT IS A SOURCE SCAN AND NOT A BEHAVIOURAL ARM
 * ============================================================================
 * This fleet is macOS-only and the product branches on `process.platform`. A
 * behavioural arm for a win32 branch CANNOT FAIL on a machine that never takes
 * the branch, so a green suite here is no evidence about Windows. Worse: a test
 * that hardcodes a POSIX fixture tests the POSIX path even when run on Windows,
 * so running the suite on a real Windows box would still not catch this class.
 *
 * Two real Windows defects have already shipped invisibly and were each found by
 * luck, late, and pinned one-at-a-time:
 *   - engine/github.js (#1592): split AGENT_WORKFORCE_GH_CANDIDATES on a hardcoded
 *     ':'. On Windows a real override is `C:\tools\gh.exe;D:\alt\gh.exe`, so ':'
 *     yields three broken fragments and gh reports missing with no diagnostic.
 *     FOUND AT ITERATION 45 of a challenge loop. Fixed to split(path.delimiter).
 *   - engine/store.js dataRootFor (#1510): joined with the AMBIENT `path` (which
 *     off Windows is path.posix), so the win32 branch answered with '/'. Fixed by
 *     joinerFor(platform) -> path.win32|path.posix, and a test that asks the
 *     function about win32 FROM macOS.
 * Both were the same shape: a platform-dependent operation using a hardcoded
 * POSIX constant instead of the platform-aware API. This card is the meta-card:
 * stop finding them one at a time by luck.
 *
 * ============================================================================
 * WHAT THIS TEST DOES (a coverage RATCHET, deliberately curated, not a lint)
 * ============================================================================
 * A blanket static lint for hardcoded ':'/'/'/ was measured and rejected: the raw
 * scan is ~all false positives (MIME ';', IPv6 ':', a name sanitizer) and missed
 * both real bugs. Instead this enumerates the current candidate sites, classifies
 * each in the INVENTORY below with a disposition + reason, and REDS on any
 * candidate that is NOT classified -- i.e. it fires exactly when someone ADDS a
 * new hardcoded platform coupling, which is when a reviewer should think about
 * Windows. It also reds on a STALE inventory entry (a classified site removed
 * from source), so the inventory cannot rot into a vacuous pass.
 *
 * STATED LIMIT (do not oversell this): the ratchet only covers Windows-hostility
 * that takes one of the ENUMERATED syntactic shapes below. The known corpus fits
 * the enumerated families; a subtler assumption (\r\n vs \n in a file the Windows
 * side parses, a case-insensitive-FS assumption, a POSIX-only child process) would
 * slip through. This reduces the surface; it does not close it. See
 * docs/windows-source-coupling-1732.md.
 *
 * RECOMMENDED FIX-SHAPE for a real hit (from docs/windows-source-coupling-1732.md):
 * make the platform-dependent function platform-INJECTABLE -- fn(platform =
 * process.platform) -- so a macOS test can assert the win32 branch, exactly as
 * engine/platform.js and store.dataRootFor already do. A source-pin (github.js)
 * is the fallback when injection is impractical.
 *
 * COMMENT HANDLING: a small character scanner (see stripComments) removes line
 * and block comments -- including a closed inline block comment before code on
 * the same line, and comment markers that appear inside a string literal --
 * while PRESERVING string contents, so a real quoted path or a dot-split is
 * still seen. It is not a full JS tokenizer: comment markers inside a REGEX
 * literal or a template-literal interpolation are not special-cased, which no
 * corpus line needs; kept zero-dependency on purpose.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const REPO = path.join(__dirname, '..');
const ENGINE = __dirname;
const REF = 'docs/windows-source-coupling-1732.md';

// --- the product source set --------------------------------------------------
// SCOPE = the code that RUNS ON THE WINDOWS TARGET (the app a Windows agent
// runs): engine/*.js + top-level *.js + bin/*.js, minus *.test.js.
// tools/*.js is DELIBERATELY EXCLUDED: it is dev/CI/release tooling that runs on
// the macOS fleet, never on a user's Windows box, so its POSIX assumptions (e.g.
// process.env.HOME in insert-release-entry.js / check-block-delivery.js) are
// correct for where it runs and are NOT in this class. The same reasoning
// excludes test-support/*.js and docs/browser-checks/*.js (test fixtures and
// render checks, fleet-only). Widen this set only to code that ships to /
// executes on Windows.
/* 🛑 THE KEY IS ALWAYS FORWARD-SLASHED, AND THIS AUDIT IS WHY IT HAS TO BE.
   These values are not only paths -- they are the JOIN KEY against INVENTORY's
   `file` field, which is written as a forward-slash literal ('engine/status.js').
   `path.join` uses the HOST separator, so on Windows every key came out
   'engine\status.js', matched no inventory row, and expectedCount returned 0 for
   ALL ELEVEN classified files at once. Measured on Windows 2026-09-05: every row
   in the inventory read as unclassified, so the ratchet was not merely wrong, it
   was inverted -- the audit built to catch Windows-hostile coupling was itself
   disabled by Windows-hostile coupling, and it is GREEN on this all-macOS fleet,
   which is the one place nobody would ever see it.

   ⚠️ `path.join` IS on this file's own portable list (line ~173) and that list is
   right: it is portable for REACHING a file. It is not portable for building a
   string you then compare to a literal. The flavour has to be chosen by what the
   value is FOR, which is the same lesson #2183 paid for with `path.extname`.
   Reads still work because Node accepts forward slashes on Windows too. */
const relKey = (...parts) => parts.join('/');

function productFiles() {
  const files = [];
  const dirScan = [
    { dir: ENGINE, prefix: 'engine' },
    { dir: path.join(REPO, 'bin'), prefix: 'bin' },
  ];
  for (const { dir, prefix } of dirScan) {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (e.isFile() && e.name.endsWith('.js') && !e.name.endsWith('.test.js')) {
        files.push(relKey(prefix, e.name));
      }
    }
  }
  for (const e of fs.readdirSync(REPO, { withFileTypes: true })) {
    if (e.isFile() && e.name.endsWith('.js') && !e.name.endsWith('.test.js')) {
      files.push(e.name);
    }
  }
  return files.sort();
}

// Remove comments while PRESERVING string literals, one {lineno, code} per line.
// A small character scanner tracking three states (in a string, in a block
// comment, in neither). It correctly handles: an inline block comment before
// code on the same line; a multi-line block whose middle lines do not start with
// a star; comment markers inside a '...'/"..."/`...` string; and a backtick
// template literal that SPANS lines (string state persists across newlines; '
// and " cannot span a raw newline, so they are cleared at each line end).
//
// It is NOT a full JS tokenizer, and cannot be without a parser (a dependency
// this test forgoes). It can be defeated ONLY by a Windows-hostile coupling
// placed adjacent, on the SAME line, to a construct it cannot tokenize:
//   - a REGEX literal containing a comment marker. A '//' inside a regex is read
//     as a line comment (dropping the rest of THAT line); a '/*' inside a regex
//     is read as a block-comment OPEN and drops lines until the next '*/'. So
//     this vector's miss is NOT bounded to a single line.
//   - a comment marker inside a template-literal ${...} interpolation.
// No corpus line triggers any of these (the negative control is green). The
// residual is real and not claimed to be zero: a coupling is counted the moment
// it does not fall inside such a mistaken span, and a multi-line block swallow
// usually also drops OTHER counts, which tends to red the EXCEED or stale arm --
// but a fully silent miss cannot be excluded without a JS parser, which this
// test forgoes.
function stripComments(src) {
  const out = [];
  let inBlock = false;
  let str = null; // open string delimiter (' " `) or null; persists across lines
  const lines = src.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let code = '';
    let j = 0;
    while (j < line.length) {
      if (inBlock) {
        const end = line.indexOf('*/', j);
        if (end === -1) { j = line.length; } else { j = end + 2; inBlock = false; }
        continue;
      }
      const ch = line[j];
      if (str) {
        code += ch;
        if (ch === '\\') { code += (line[j + 1] || ''); j += 2; continue; }
        if (ch === str) str = null;
        j++;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === '`') { str = ch; code += ch; j++; continue; }
      if (ch === '/' && line[j + 1] === '/') { break; }              // line comment to EOL
      if (ch === '/' && line[j + 1] === '*') { inBlock = true; j += 2; continue; } // block open
      code += ch; j++;
    }
    // ' and " cannot legally span a raw newline; only a backtick template can.
    if (str === "'" || str === '"') str = null;
    out.push({ lineno: i + 1, code });
  }
  return out;
}

// A file's source with comments removed (strings preserved) -- used by the
// positive pins so they assert on CODE, not on prose. Without this a pin's match
// is satisfied by an explanatory comment that merely NAMES the portable API (the
// raw-source-match-cannot-tell-code-from-a-description-of-code trap).
function codeText(rel) {
  return stripComments(fs.readFileSync(path.join(REPO, rel), 'utf8'))
    .map((l) => l.code)
    .join('\n');
}

// --- the Windows-hostile candidate FAMILIES -----------------------------------
// Each regex matches a SHAPE that is POSIX-valid but potentially Windows-hostile.
// path.delimiter / path.sep / path.join / os.EOL / os.homedir are the portable
// forms and are deliberately NOT matched. Each `re` is matched GLOBALLY per line
// (see countMatches), so two couplings on one line count as two.
//
// DELIBERATELY NOT a family: manual `a + '/' + b` path concat. It is dominated
// by legitimate URL/string building (which always uses '/', never a path
// separator), so scanning it is nearly all false-red for no coverage of the
// known corpus. The portable fix for a real one is still path.join; it is just
// not worth the merge friction to scan for. (Dropped after iteration 2.)
const FAMILIES = [
  {
    name: 'path-delimiter-literal',
    // .split(':') / .join(';') etc -- a hardcoded PATH separator. path.delimiter
    // is ':' on POSIX and ';' on Windows; a literal asserts one platform.
    // Tolerates inner whitespace and a limit/extra arg: .split( ':' ), .split(':', 2).
    re: /\.(?:split|join)\(\s*(['"])[:;]\1\s*[,)]/,
  },
  {
    name: 'fs-root-literal',
    // '/tmp' '/home/' '/Users/' '/var/' used as a filesystem path. Windows has
    // none of these; os.tmpdir()/os.homedir() are the portable forms. '/tmp' has
    // a right boundary so '/tmpfile'/'/tmpl' do not false-match.
    re: /(['"])(?:\/tmp(?![A-Za-z0-9])|\/home\/|\/Users\/|\/var\/)/,
  },
  {
    name: 'env-home',
    // process.env.HOME is undefined on Windows (it is USERPROFILE there);
    // os.homedir() is portable. Catches dot and bracket access. The DESTRUCTURE
    // spelling (const {HOME} = process.env) is caught by the sibling family
    // `env-home-destructure` below (#1732 follow-up: closing a documented gap).
    re: /process\.env(?:\.HOME\b|\[\s*(['"])HOME\1\s*\])/,
  },
  {
    name: 'env-home-destructure',
    // The destructure spelling of the env-home coupling: `const {HOME} = process.env`
    // (also let/var, and HOME among other keys). Off Windows HOME is set so it reads
    // fine; on Windows it is undefined (USERPROFILE is the var), so a HOME pulled out
    // this way and used as a path root fails invisibly, exactly like the dot/bracket
    // form. Left uncaught by the env-home regex and documented as a gap in
    // docs/windows-source-coupling-1732.md; closed here because it has a low-noise
    // signature (destructuring HOME out of process.env is almost never benign -- the
    // reason to extract it is to use it as a path). `\bHOME\b` is word-bounded so
    // HOMEBREW / HOME_DIR do not match. os.homedir() is the portable form. Single-line
    // only: the scanner is line-by-line (see stripComments), so a destructure spanning
    // multiple lines is not caught -- same enumerated-shapes floor as every family here.
    re: /(?:const|let|var)\s*\{[^}]*\bHOME\b[^}]*\}\s*=\s*process\.env\b/,
  },
  {
    name: 'fs-const-platform-flag',
    // An fs.constants open flag that is UNDEFINED on win32. OR-ing an undefined
    // value in (`X | undefined === X`) makes the flag SILENTLY VANISH there, with
    // no error and no behavioural signal on macOS where the flag IS defined -- the
    // #1761 / #1776 class (an O_NOFOLLOW symlink guard that evaporates on the one
    // platform the module ships to). Only the win32-UNDEFINED members are listed;
    // the always-defined ones (O_RDONLY/O_WRONLY/O_RDWR/O_CREAT/O_EXCL/O_TRUNC/
    // O_APPEND) never vanish and are deliberately NOT matched, to keep the family
    // low-noise. The portable-fix shape is NOT "use a portable API" (there is none
    // for O_NOFOLLOW) but "make the guard's effect testable regardless of the flag"
    // -- capture it undefined-safe and behaviour-pin the protection platform-
    // independently, as engine/securewrite.js does (its refuseSymlinkTarget hand
    // check runs even when the kernel flag is absent). See
    // docs/windows-source-coupling-1732.md.
    re: /fs\.constants\.O_(?:NOFOLLOW|SYMLINK|DIRECTORY|DIRECT|NOATIME|NONBLOCK|DSYNC|SYNC)\b/,
  },
];

// --- THE INVENTORY ------------------------------------------------------------
// Every CURRENT candidate occurrence, classified by `family` with an expected
// `count` (how many code matches of that family this row accounts for; default
// 1). Classification is COUNT-BASED per (file, family): the ratchet reds when a
// file's actual family-match count EXCEEDS the sum of inventory counts for that
// (file, family). That closes the same-line-injection hole a line-substring
// match had -- a hostile coupling appended to a line that already carries an
// inventoried needle still raises the count, so it still reds. `contains` is a
// distinctive line substring, kept for the stale check and for documentation.
//
// `count` serves BOTH arms: the EXCEED arm sums it as "family matches accounted
// for", and the stale arm asserts `contains` occurs exactly `count` times. These
// coincide because every classified line here carries exactly ONE family match,
// so one row == one line == count occurrences of a distinctive `contains`. A
// future line carrying TWO same-family matches is the one shape this cannot
// represent cleanly (a single `contains` for it would occur once, not twice);
// split it into two rows with line-distinct `contains`, or pick a `contains`
// that spans both matches. No corpus line needs that today.
// Dispositions:
//   benign-mime      -- ';' is the MIME parameter separator (content-type), not a path
//   benign-cookie    -- ';' is the RFC 6265 cookie-pair separator, not a path
//   benign-nonpath   -- ':' is a non-path separator (IPv6 hextets)
//   sanitizer        -- deliberately replaces path-ish chars; already handles '\\'
//   posix-root-fallback -- os.tmpdir() is used; '/tmp' is an extra known root, harmless on Windows
//   macos-only-branch   -- reached only on the macOS path (tmux / launchd), not on Windows
//   linux-only-branch   -- reached only when process.platform is linux (a Kosmos Cloud box), not on Windows
//   guarded-vanish      -- an fs.constants flag undefined on win32, captured undefined-safe
//                          (`|| 0`) AND behaviour-pinned platform-independently (securewrite)
//   benign-nonblock     -- O_NONBLOCK is a fifo-avoidance flag, not a security guard; its
//                          win32 absence changes nothing that matters
// Add a row ONLY after confirming the site is not a real Windows bug; a real hit
// gets FIXED (and carded per instance), not inventoried.
const INVENTORY = [
  // --- benign MIME ';' parsing (content-type) ---
  { file: 'server.js', family: 'path-delimiter-literal', count: 1, contains: "|| '').split(';')[0].trim().toLowerCase()", disposition: 'benign-mime', why: 'content-type header parse; ; is the MIME param separator' },
  { file: 'server.js', family: 'path-delimiter-literal', count: 1, contains: "String(req.headers['content-type'] || '').split(';')[0].trim(),", disposition: 'benign-mime', why: 'content-type header parse; ; is the MIME param separator' },
  { file: 'engine/attachments.js', family: 'path-delimiter-literal', count: 1, contains: ".toLowerCase().split(';')[0].trim()", disposition: 'benign-mime', why: 'content-type parse' },
  { file: 'engine/attachments.js', family: 'path-delimiter-literal', count: 1, contains: ").split(';')[0].trim().slice(0, 100)", disposition: 'benign-mime', why: 'content-type parse' },
  { file: 'engine/unfurl.js', family: 'path-delimiter-literal', count: 2, contains: ".toLowerCase().split(';')[0].trim()", disposition: 'benign-mime', why: 'content-type parse (two identical sites, lines 312 & 340)' },
  // --- benign cookie ';' parsing (#1946 board-auth) ---
  { file: 'engine/boardauth.js', family: 'path-delimiter-literal', count: 1, contains: "String(raw).split(';')", disposition: 'benign-cookie', why: 'Cookie header parse (#1946); ; is the RFC 6265 cookie-pair separator, identical on every platform' },
  // --- the ';' that IS the Windows separator (#570 PATHEXT) ---
  { file: 'engine/runners.js', family: 'path-delimiter-literal', count: 1, contains: ".split(';').map((e) => e.trim()).filter(Boolean)", disposition: 'win32-only-branch', why: "PATHEXT parse inside pathextCandidates' win32 arm; ';' is the separator Windows itself uses for PATHEXT, so the literal is CORRECT here rather than tolerated -- and the arm is unreachable off win32 (platform-injected, both branches asserted from macOS in runners.pathext-win32-570.test.js)" },
  { file: 'engine/runners.js', family: 'path-delimiter-literal', count: 1, contains: ".split(';').map((e) => e.trim().toUpperCase())", disposition: 'win32-only-branch', why: "PATHEXT parse inside hasExecutableExt's win32 membership test (#2270); ';' is the separator Windows uses for PATHEXT, correct here rather than tolerated -- the ext check runs only on the win32 branch (platform-injected, asserted from macOS in runners.win-runnable-2270.test.js). A SECOND row, not a bumped count, per this file's rule" },
  // --- benign non-path ':' (IPv6 hextets in the SSRF guard) ---
  { file: 'engine/unfurl.js', family: 'path-delimiter-literal', count: 1, contains: "hex.split(':').filter(Boolean)", disposition: 'benign-nonpath', why: 'IPv6 hextet parse; : is the v6 separator' },
  { file: 'engine/unfurl.js', family: 'path-delimiter-literal', count: 1, contains: "const parts = low.split(':')", disposition: 'benign-nonpath', why: 'IPv6 hextet parse; : is the v6 separator' },
  { file: 'engine/windrives.js', family: 'path-delimiter-literal', count: 1, contains: "const a = head ? head.split(':') : [];", disposition: 'benign-nonpath', why: 'IPv6 hextet parse (#7232 canonical6, is a share server this computer); : is the v6 separator' },
  { file: 'engine/windrives.js', family: 'path-delimiter-literal', count: 1, contains: "(tail ? tail.split(':') : [])", disposition: 'benign-nonpath', why: 'IPv6 hextet parse (#7232 canonical6, the groups after ::); : is the v6 separator' },
  { file: 'engine/windrives.js', family: 'path-delimiter-literal', count: 1, contains: "parseInt(g, 16).toString(16)).join(':')", disposition: 'benign-nonpath', why: 'IPv6 address rebuilt from its hextets (#7232 canonical6); : is the v6 separator' },
  { file: 'engine/startcommands.js', family: 'path-delimiter-literal', count: 1, contains: "if (!win) return value.split(':');", disposition: 'benign-nonpath', why: "a PATH= assignment parsed out of a POSIX shell command line (a hook or server command): : is the separator of that shell syntax, Git Bash on Windows included (measured, #8451), not the host's path.delimiter (#5774); splitPathValue keeps the plain split off Windows" },
  { file: 'engine/startcommands.js', family: 'path-delimiter-literal', count: 1, contains: "const out = value.split(':').map(drive);", disposition: 'benign-nonpath', why: "the same PATH= value on Windows: Git Bash splits it on : too (measured, #8451), so every plain piece is kept; the value is also read with the home in its Git Bash /c/ form, in addition" },
  { file: 'engine/startcommands.js', family: 'path-delimiter-literal', count: 1, contains: "for (const p of form.split(':').map(drive))", disposition: 'benign-nonpath', why: "the same PATH= value on Windows with home/temp folders rewritten as Git Bash holds them (/c/...): bash splits that on : too (measured, #8451)" },
  { file: 'engine/startcommands.js', family: 'path-delimiter-literal', count: 1, contains: "for (const dir of String(envGet(env, 'PATH') || '').split(';')) {", disposition: 'benign-nonpath', why: "gitBashRoot runs only on Windows (a hook line or a server word) and reads the WINDOWS PATH to find git.exe, as Claude Code does: ; is that list's separator wherever the board runs (#8451)" },
  { file: 'engine/startcommands.js', family: 'path-delimiter-literal', count: 1, contains: ".flatMap((d) => String(d || '').split(';'))", disposition: 'benign-nonpath', why: "a converted variable's value as Kosmos holds it (a list for LD_LIBRARY_PATH and ORIGINAL_PATH; splitting a single folder only over-names) before Git Bash converts it item by item (measured, #8451): ; is its separator, used only on the win branch of splitPathValue" },
  { file: 'engine/restoresink.js', family: 'path-delimiter-literal', count: 1, contains: "const [name, , id, members = ''] = line.split(':')", disposition: 'benign-nonpath', why: "an /etc/group line (name:password:gid:members); ':' is that file's field separator, not a path list. isPrivateGroup is called only on the non-win32 branch of restoresink's root check (#5536)" },
  { file: 'engine/backupupload.js', family: 'path-delimiter-literal', count: 1, contains: ".toLowerCase().split(';')", disposition: 'benign-nonpath', why: "AWS SigV4's X-Amz-SignedHeaders: header names joined by ';', fixed by the protocol on every platform; not a path list (#5535)" },
  { file: 'engine/pagecompress.js', family: 'path-delimiter-literal', count: 1, contains: ".toLowerCase().split(';')", disposition: 'benign-nonpath', why: "HTTP Accept-Encoding: an encoding and its q parameter are ';'-separated by RFC 9110 on every platform; not a path list (#7490)" },
  // --- name sanitizer (already handles backslash) ---
  { file: 'engine/projects.js', family: 'path-delimiter-literal', count: 1, contains: ".split('/').join('-').split('\\\\').join('-').split(':').join('-')", disposition: 'sanitizer', why: 'name sanitizer; replaces / \\ : with -, Windows-aware' },
  { file: 'engine/projects.js', family: 'path-delimiter-literal', count: 1, contains: ".split('/').join('').split('\\\\').join('').split(':').join('')", disposition: 'sanitizer', why: 'name sanitizer; strips / \\ :, Windows-aware' },
  // --- posix-root fallbacks (os.tmpdir() used; '/tmp' is a harmless extra) ---
  { file: 'engine/tunnelstate.js', family: 'fs-root-literal', count: 1, contains: "const CLOUD_DIR = '/var/lib/kosmos-tunnel';", disposition: 'linux-only-branch', why: "kosmos#9838: a Kosmos Cloud box's tunnel state folder, made by the coordinator's cloud-init; pick() answers the home folder for any platform but linux before the folder is looked at" },
  { file: 'engine/projects.js', family: 'fs-root-literal', count: 1, contains: "[os.tmpdir(), '/tmp']", disposition: 'posix-root-fallback', why: "os.tmpdir() is the real root; '/tmp' is an extra known root, never matches on Windows" },
  { file: 'engine/create.js', family: 'fs-root-literal', count: 1, contains: "roots.push('/private/tmp');", disposition: 'macos-only-branch', why: "#4279 tempRoots: /tmp's /private spelling, as launchd may report it; launchd path only" },
  { file: 'engine/create.js', family: 'fs-root-literal', count: 1, contains: "roots.push('/private/var/folders');", disposition: 'macos-only-branch', why: "#4279 tempRoots: /var/folders' /private spelling; launchd path only" },
  { file: 'engine/feedbacksend.js', family: 'fs-root-literal', count: 1, contains: "const LEFTOVER_ROOTS = ['/tmp', '/private/tmp',", disposition: 'posix-root-fallback', why: "#5294 sandboxed() and #9652 leftoverRoots() share this one list: FIXED POSIX temp roots that mark a fixture's data root as a test (os.tmpdir() refused: it follows TMPDIR, so TMPDIR=/ would make a real install look like a test). On Windows none resolve and the test-runner signal alone applies, as the code says" },
  { file: 'engine/feedbacksend.js', family: 'fs-root-literal', count: 1, contains: "'/var/folders', '/private/var/folders'];", disposition: 'posix-root-fallback', why: "#5294 sandboxed() and #9652 leftoverRoots(): the same list's macOS temp roots, the same reasoning (on Windows leftoverRoots() uses os.tmpdir() instead)" },
  { file: 'engine/status.js', family: 'fs-root-literal', count: 1, contains: "[os.tmpdir(), '/tmp']", disposition: 'posix-root-fallback', why: "os.tmpdir() is the real root; '/tmp' extra" },
  { file: 'engine/setup-assistant.js', family: 'fs-root-literal', count: 1, contains: "const TEMP_ROOTS = ['/tmp', '/private/tmp'", disposition: 'posix-root-fallback', why: "#5516 launchPathDirs temp roots, shared since #5774 route 5 (plugin folders a variable names): os.tmpdir() is the real root and is always read beside these extra POSIX spellings; both callers return before this on Windows (the guard is unsupported there)" },
  { file: 'engine/setup-assistant.js', family: 'fs-root-literal', count: 1, contains: "'/var/tmp', '/private/var/tmp']", disposition: 'posix-root-fallback', why: "#5516 launchPathDirs temp roots: the same list's '/var/tmp' spellings, the same reasoning" },
  { file: 'engine/linuxjob.js', family: 'fs-root-literal', count: 1, contains: "path.join('/var/lib/systemd/linger', os.userInfo().username)", disposition: 'posix-root-fallback', why: "#4918 review 24: logind's own linger record, a fallback when loginctl show-user lags the enable; linuxjob is the systemd (Linux-only) arm and never runs on Windows, where the path would simply not exist" },
  { file: 'engine/status.js', family: 'fs-root-literal', count: 1, contains: "process.env.TMUX_TMPDIR || '/tmp'", disposition: 'macos-only-branch', why: 'tmux socket path; tmux does not exist on Windows so this branch is macOS-only' },
  // --- macOS-only launchd path ---
  { file: 'engine/machine.js', family: 'env-home', count: 1, contains: "path.join(process.env.HOME || '', 'Library', 'LaunchAgents')", disposition: 'macos-only-branch', why: 'macOS LaunchAgents path; the Library/LaunchAgents branch is macOS-only' },
  { file: 'engine/boardrestart.js', family: 'env-home', count: 1, contains: "path.join(process.env.HOME || '', 'Library', 'LaunchAgents')", disposition: 'macos-only-branch', why: 'macOS LaunchAgents path (#2238); the com.kosmos.board self-restart is a macOS/launchd-only primitive (launchctl, com.kosmos.board.plist). On Windows HOME is undefined so the dir is absent, canSelfRestart returns false, and the route falls back to a manual restart -- the same fail-safe branch machine.js takes here' },
  // --- fs.constants flags undefined on win32 (the #1761/#1776 vanishing-guard class) ---
  { file: 'engine/instructions.js', family: 'fs-const-platform-flag', count: 1, contains: 'const KERNEL_NOFOLLOW = fs.constants.O_NOFOLLOW', disposition: 'guarded-vanish', why: '#1777 item 3: the CLAUDE.md.previous backup open ORs it in undefined-safe as (NOFOLLOW || 0), and refuseSymlinkTarget(..., undefined) runs before the open on every platform. Behaviour-pinned from macOS by the _setNofollowForTest(undefined) arm in instructions.test.js, which reds by name when the hand check is deleted (the kernel-flag arm beside it stays green, which is why the seam exists)' },
  { file: 'engine/instructions.js', family: 'fs-const-platform-flag', count: 1, contains: 'fs.constants.O_NONBLOCK', disposition: 'benign-nonblock', why: 'paired with O_NOFOLLOW to avoid blocking on a fifo; its win32 absence is not a security regression' },
  { file: 'engine/securewrite.js', family: 'fs-const-platform-flag', count: 1, contains: 'const NOFOLLOW = fs.constants.O_NOFOLLOW', disposition: 'guarded-vanish', why: 'THE EXEMPLAR (#1776): captured undefined-safe as (NOFOLLOW || 0) and the refuseSymlinkTarget hand check runs even when the kernel flag is absent, so the protection is platform-independent and pinned in securewrite.test.js' },
  { file: 'server.js', family: 'fs-const-platform-flag', count: 2, contains: 'const NOFOLLOW = fs.constants.O_NOFOLLOW', disposition: 'guarded-vanish', why: 'TWO byte-identical sites, both captured undefined-safe as (NOFOLLOW || 0) and paired with a platform-independent lstat hand check (isSymbolicLink refusal) that runs regardless of the kernel flag: #1652 /api/agent-import-file (pinned by the TOCTOU symlink arm in server.agent-import-1652.test.js) and #2682 /api/agent-import-folder, its folder sibling, which mirrors the same hardened read (pinned by the symlink arm in server.agent-import-folder-2682.test.js). Count 2, not a second row: the two lines are identical, so a distinct per-line `contains` is impossible and one row with count 2 is the only clean representation, exactly as this file notes for identical same-family lines' },
  { file: 'server.js', family: 'fs-const-platform-flag', count: 2, contains: 'const NONBLOCK = fs.constants.O_NONBLOCK', disposition: 'benign-nonblock', why: 'TWO byte-identical sites (#1652 /api/agent-import-file and #2682 /api/agent-import-folder): O_NONBLOCK is paired with O_NOFOLLOW to keep a fifo swapped into the TOCTOU window from blocking the open (as instructions.js/workerfile.js do); the fstat isFile check refuses the fifo, so its win32 absence is not a security regression. Count 2 for the same reason as the NOFOLLOW row above: identical lines cannot carry line-distinct `contains`' },
  { file: 'server.js', family: 'fs-const-platform-flag', count: 1, contains: 'fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0)', disposition: 'guarded-vanish', why: '#5165 + #4997 sendFileDownload, the one download route: ORed in undefined-safe. On win32, where O_NOFOLLOW is absent, the open descriptor is checked with projects.sameOpenedFile against the file the listed-mode gates passed (inode, or size and times where a drive reports inode 0) and the gates run again, so a swapped link is refused there too' },
  { file: 'server.js', family: 'fs-const-platform-flag', count: 1, contains: '| (fs.constants.O_NONBLOCK || 0);', disposition: 'benign-nonblock', why: '#5165 + #4997 sendFileDownload (the same line as the O_NOFOLLOW row above): keeps a FIFO swapped in after the gates from hanging the open; the fstat isFile check (sameOpenedFile) refuses it, so its win32 absence is not a security regression' },
  { file: 'engine/instructionreread.js', family: 'fs-const-platform-flag', count: 1, contains: 'fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0)', disposition: 'guarded-vanish', why: 'kosmos#8912 readPlain (the changes file in an agent folder): ORed in undefined-safe. On win32, where O_NOFOLLOW is absent, a link there IS followed (kosmos#8916 item 3); nothing it points at is carried into the next notice unless its bytes hash to what Kosmos last wrote, kept in its own data folder' },
  { file: 'engine/adminkey.js', family: 'fs-const-platform-flag', count: 1, contains: 'const NOFOLLOW = fs.constants.O_NOFOLLOW', disposition: 'guarded-vanish', why: 'kosmos#7892 read() of admin-key.json: captured and ORed in undefined-safe as (NOFOLLOW || 0); where it is absent, an lstat isSymbolicLink refusal runs before the open. The link arm in engine/adminkey-7892.test.js is skipped on win32 (it makes a symlink); with the kernel flag removed on macOS, the lstat check alone was measured refusing the same link. The admin key itself is a Mac Secure Enclave key' },
  { file: 'engine/handoversend.js', family: 'fs-const-platform-flag', count: 1, contains: 'fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0)', disposition: 'guarded-vanish', why: 'kosmos#8738 readIndex (send-<id>.index.json, the pack index holding a naming key): ORed in undefined-safe. On win32 it is a plain read-only open that follows a link; the file lives in the board data folder under the folder ACL, and the mode check is skipped there as the comment says' },
  { file: 'engine/restorekey.js', family: 'fs-const-platform-flag', count: 1, contains: 'const NOFOLLOW = fs.constants.O_NOFOLLOW', disposition: 'guarded-vanish', why: 'kosmos#11288 read() of restore-key.json: captured and ORed in undefined-safe as (NOFOLLOW || 0); where it is absent, an lstat isSymbolicLink refusal runs before the open, as in engine/adminkey.js' },
  { file: 'engine/backuppooltable.js', family: 'fs-const-platform-flag', count: 1, contains: 'const NOFOLLOW = fs.constants.O_NOFOLLOW', disposition: 'guarded-vanish', why: 'kosmos#10544 the backup pool name table (readHeader, loadTable, appendLine): captured and ORed in undefined-safe as (NOFOLLOW || 0); where it is absent, an lstat link refusal runs before each open and the opened file is checked by inode and size, and the link tests in engine/backuppooltable-10544.test.js run on Windows' },
  { file: 'engine/restorekey.js', family: 'fs-const-platform-flag', count: 1, contains: '| (fs.constants.O_NONBLOCK || 0));', disposition: 'benign-nonblock', why: 'kosmos#11288 read() (the open the O_NOFOLLOW row above is for): keeps a FIFO at restore-key.json from hanging the board; the fstat isFile check refuses it, so its win32 absence (no FIFOs there) is not a regression' },
  { file: 'engine/instructionreread.js', family: 'fs-const-platform-flag', count: 1, contains: '| (fs.constants.O_NONBLOCK || 0));', disposition: 'benign-nonblock', why: 'kosmos#8912 readPlain (the same line as the O_NOFOLLOW row above): keeps a FIFO left at the path from hanging the open; the fstat isFile check refuses it, so its win32 absence (no FIFOs there) is not a regression' },
  { file: 'engine/restoresink.js', family: 'fs-const-platform-flag', count: 1, contains: 'fd = fs.openSync(file, flags | (fs.constants.O_NOFOLLOW || 0))', disposition: 'guarded-vanish', why: '#5536 slice 3 openSame: ORed in undefined-safe (|| 0), so on win32 it vanishes and the fstat dev/ino check against the file just lstat-ed refuses a swapped link (review 1 of restoreresume-5536)' },
  { file: 'engine/restoresink.js', family: 'fs-const-platform-flag', count: 1, contains: 'const flags = resume ? fs.constants.O_RDWR | (fs.constants.O_NOFOLLOW || 0)', disposition: 'guarded-vanish', why: '#5536 slice 3 resume record open (positioned writes): undefined-safe (|| 0) on win32, where the fstat dev/ino check against the record readRecord read refuses a swapped link before anything is appended' },
  { file: 'engine/filehash.js', family: 'fs-const-platform-flag', count: 1, contains: 'const FP_NOFOLLOW = fs.constants.O_NOFOLLOW', disposition: 'guarded-vanish', why: '#6761 background fingerprint read of a listed Files row: ORed in undefined-safe (|| 0), so on win32 it vanishes and the before/after fstat identity check against the listed file still refuses a swapped link' },
  { file: 'engine/filehash.js', family: 'fs-const-platform-flag', count: 1, contains: 'const FP_NONBLOCK = fs.constants.O_NONBLOCK', disposition: 'benign-nonblock', why: '#6761: keeps a FIFO swapped in after the listing from blocking the background fingerprint read; undefined-safe (|| 0) on win32, where the identity check refuses a non-regular file anyway' },
  { file: 'engine/remote-report.js', family: 'fs-const-platform-flag', count: 1, contains: '(fs.constants.O_NOFOLLOW || 0)', disposition: 'macos-only-branch', why: 'kosmos#10493 appLast read of app-last.json: in the product reached only when the platform is darwin (the Mac app writes the record), so win32 never opens it; refuses a symlink at the path' },
  { file: 'engine/remote-report.js', family: 'fs-const-platform-flag', count: 1, contains: '(fs.constants.O_NONBLOCK || 0)', disposition: 'benign-nonblock', why: 'kosmos#10493: keeps a FIFO at app-last.json from blocking the board; there is no isFile check, since a FIFO yields at most 4096 bytes reduced to fixed values; undefined-safe (|| 0), and the read runs only on darwin' },
  { file: 'engine/fileline.js', family: 'fs-const-platform-flag', count: 1, contains: 'const NOFOLLOW = fs.constants.O_NOFOLLOW', disposition: 'guarded-vanish', why: 'kosmos#9843 read of a listed file\'s first words: ORed in undefined-safe (|| 0), so on win32 it vanishes and the fstat check in lineOf (a regular file, and the same file the listing walked, by projects.sameOpenedFile) still refuses a swapped link' },
  { file: 'engine/fileline.js', family: 'fs-const-platform-flag', count: 1, contains: 'const NONBLOCK = fs.constants.O_NONBLOCK', disposition: 'benign-nonblock', why: 'kosmos#9843: keeps a FIFO swapped in after the walk from hanging the open (and with it the board); the fstat isFile check refuses the FIFO, so its win32 absence is not a security regression' },
  { file: 'engine/filepreview.js', family: 'fs-const-platform-flag', count: 1, contains: 'const KERNEL_NOFOLLOW = fs.constants.O_NOFOLLOW', disposition: 'guarded-vanish', why: '#4997 Files preview/download read: ORed in undefined-safe as (NOFOLLOW || 0), and the fstat identity check (projects.sameOpenedFile against the walked file: the inode, or size and times where a drive reports inode 0; a regular file) refuses a swapped link on every platform. Pinned, by its own refusal sentence, with the kernel flag taken away (_setNofollowForTest(undefined)) by the race arm in server.files-preview-4997.test.js' },
  { file: 'engine/filepreview.js', family: 'fs-const-platform-flag', count: 1, contains: 'const NONBLOCK = fs.constants.O_NONBLOCK', disposition: 'benign-nonblock', why: '#4997: keeps a FIFO swapped in after the walk from hanging the open (and with it the board); the fstat isFile check refuses the FIFO, so its win32 absence is not a security regression' },
  { file: 'engine/commitments.js', family: 'fs-const-platform-flag', count: 1, contains: '| (fs.constants.O_NOFOLLOW || 0));', disposition: 'guarded-vanish', why: 'kosmos#9450 READ_DEFAULT (an agent commitments record): ORed in undefined-safe. The lstat before it refuses a link on every platform; on win32, where the flag is absent, a link renamed in between the lstat and the open IS followed (as instructionreread.js). No dev/ino check is added, because a writer renaming a fresh record in between is the normal case there (the race this card fixes), and only Kosmos writes the store' },
  { file: 'engine/commitments.js', family: 'fs-const-platform-flag', count: 1, contains: '(fs.constants.O_NONBLOCK || 0) |', disposition: 'benign-nonblock', why: 'kosmos#9450 READ_DEFAULT (the same open line): keeps a FIFO renamed in after the lstat from hanging the synchronous read in the request handler; the fstat isFile check refuses it, and win32 has no FIFOs, so its absence there is not a regression' },
  { file: 'engine/pdfpreview.js', family: 'fs-const-platform-flag', count: 1, contains: 'fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK || 0)', disposition: 'benign-nonblock', why: 'kosmos#9218 readPdf (kosmos preview): ORed in undefined-safe, so it vanishes on win32. It keeps a FIFO named as the PDF from hanging the command; the fstat isFile check refuses it, and win32 has no FIFOs, so its absence there is not a regression' },
  { file: 'engine/backupdevicekey.js', family: 'fs-const-platform-flag', count: 1, contains: '| (fs.constants.O_NOFOLLOW || 0)', disposition: 'guarded-vanish', why: '#5535 E0.6 slice (b), reading the connector mac_key: ORed in undefined-safe; where it is 0 (win32) the open follows a link, so the reader then requires the NAME not to be a link (lstat) and to name the very file it opened (the fstat dev/ino against the lstat), and refuses otherwise, on every platform (header of engine/backupdevicekey.js).' },
  { file: 'engine/backupdevicekey.js', family: 'fs-const-platform-flag', count: 1, contains: '| (fs.constants.O_NONBLOCK || 0)', disposition: 'benign-nonblock', why: '#5535 E0.6 slice (b), the same open line: keeps a FIFO swapped in for the key file from hanging the read; the fstat isFile check right after refuses anything but a plain file on every platform, so its win32 absence is not a security gap.' },
  { file: 'server.js', family: 'fs-const-platform-flag', count: 1, contains: 'fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK || 0));', disposition: 'benign-nonblock', why: '#6734 sendFileStream (attachment download and preview): keeps a FIFO swapped in for a stored file from hanging the open; the fstat isFile check right after refuses anything but a plain file on every platform, so its win32 absence is not a security gap' },
  { file: 'engine/attachments.js', family: 'fs-const-platform-flag', count: 1, contains: 'fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK || 0));', disposition: 'benign-nonblock', why: '#6734 textHead (a text attachment\'s snippet): keeps a FIFO swapped in for a stored file from hanging the open; the fstat isFile check right after refuses anything but a plain file on every platform, so its win32 absence is not a security gap' },
  { file: 'engine/undo.js', family: 'fs-const-platform-flag', count: 1, contains: 'const NOFOLLOW = fs.constants.O_NOFOLLOW', disposition: 'guarded-vanish', why: '#4491 the undo copier opens the file it keeps once, with this flag ORed in undefined-safe as (X || 0); on every platform the lstat link refusal before the open and credentialVerdict\'s device-and-inode check on the OPENED file refuse a swapped link or a credential (engine/undo-credential-4491.test.js)' },
  { file: 'engine/undo.js', family: 'fs-const-platform-flag', count: 1, contains: 'const NONBLOCK = fs.constants.O_NONBLOCK', disposition: 'benign-nonblock', why: '#4491 the undo copier opens the file it keeps once, with this flag ORed in undefined-safe as (X || 0); on every platform the lstat link refusal before the open and credentialVerdict\'s device-and-inode check on the OPENED file refuse a swapped link or a credential (engine/undo-credential-4491.test.js)' },
  { file: 'engine/filenotices.js', family: 'fs-const-platform-flag', count: 1, contains: 'const NOFOLLOW = fs.constants.O_NOFOLLOW', disposition: 'guarded-vanish', why: 'kosmos#8464 the file-owner scale fingerprint opens the file once with this flag ORed in undefined-safe as (X || 0); where it is 0 (win32) the open may follow a link, and on every platform the reader then requires the NAME (lstat) to have the device and inode of the file it OPENED (fstat) and refuses otherwise, and refuses a file with more than one link (engine/filenotices-scale-8464.test.js, "the fingerprint refuses a name that is not the file it opened")' },
  { file: 'engine/filenotices.js', family: 'fs-const-platform-flag', count: 1, contains: 'const NONBLOCK = fs.constants.O_NONBLOCK', disposition: 'benign-nonblock', why: 'kosmos#8464 the same open: keeps a FIFO swapped in for the file from hanging the board; the fstat isFile check right after refuses anything but a plain file on every platform, so its win32 absence is not a security gap' },
  { file: 'engine/replyfile.js', family: 'fs-const-platform-flag', count: 1, contains: 'const NOFOLLOW = fs.constants.O_NOFOLLOW', disposition: 'guarded-vanish', why: '#6726 a reply attachment\'s read: ORed in undefined-safe as (NOFOLLOW || 0), and on every platform readOwn resolves the given path again to the checked real path and requires the file there and the open descriptor to be the checked file (dev/ino, isFile, one link), so a swapped link is refused without the kernel flag (server.reply-file-6726.test.js r2-7, r3-4)' },
  { file: 'engine/sheetpreview.js', family: 'fs-const-platform-flag', count: 1, contains: '(fs.constants.O_NOFOLLOW || 0)', disposition: 'guarded-vanish', why: '#8122 an attached spreadsheet\'s read (fromFile): ORed in undefined-safe; on every platform an lstat refuses a link before the open and the opened file must be the lstat one (bigint dev/ino), so a swapped link is refused without the kernel flag (engine/sheetpreview.test.js fromFile arms)' },
  { file: 'engine/sheetpreview.js', family: 'fs-const-platform-flag', count: 1, contains: '(fs.constants.O_NONBLOCK || 0)', disposition: 'benign-nonblock', why: '#8122: keeps a FIFO from hanging the open (and the board); the fstat isFile check refuses the FIFO, so its win32 absence is not a security regression' },
  { file: 'engine/replyfile.js', family: 'fs-const-platform-flag', count: 1, contains: 'const NONBLOCK = fs.constants.O_NONBLOCK', disposition: 'benign-nonblock', why: '#6726: keeps a FIFO swapped in after the check from hanging the open (and the board); the fstat isFile check refuses the FIFO, so its win32 absence is not a security regression' },
  { file: 'engine/brief.js', family: 'fs-const-platform-flag', count: 1, contains: 'const NOFOLLOW = fs.constants.O_NOFOLLOW', disposition: 'guarded-vanish', why: '#3595 BRIEF.md goal read: captured undefined-safe as (NOFOLLOW || 0), and an lstat isFile check refuses a symlink before the open on every platform (engine/brief.test.js symlink arm)' },
  { file: 'engine/brief.js', family: 'fs-const-platform-flag', count: 1, contains: 'const NONBLOCK = fs.constants.O_NONBLOCK', disposition: 'benign-nonblock', why: 'avoids blocking on a fifo during the BRIEF.md read-open (lstat already refuses a non-file); its win32 absence changes nothing that matters' },
  { file: 'engine/workerfile.js', family: 'fs-const-platform-flag', count: 1, contains: 'fs.constants.O_RDONLY | fs.constants.O_NONBLOCK', disposition: 'benign-nonblock', why: 'O_NONBLOCK avoids blocking on a fifo during a read-open; its win32 absence changes nothing that matters' },
];

// Count family matches per (file, family), scanning non-comment lines only.
// Returns Map keyed `${file} ${family}` -> { count, lines: [{lineno, text}] }.
function collectByFileFamily() {
  const map = new Map();
  for (const rel of productFiles()) {
    let src;
    try { src = fs.readFileSync(path.join(REPO, rel), 'utf8'); } catch { continue; }
    for (const { lineno, code } of stripComments(src)) {
      for (const fam of FAMILIES) {
        const g = new RegExp(fam.re.source, fam.re.flags.includes('g') ? fam.re.flags : fam.re.flags + 'g');
        const n = (code.match(g) || []).length;
        if (n > 0) {
          const key = rel + ' ' + fam.name;
          const e = map.get(key) || { count: 0, lines: [] };
          e.count += n;
          e.lines.push({ lineno, text: code.trim() });
          map.set(key, e);
        }
      }
    }
  }
  return map;
}

function expectedCount(file, family) {
  return INVENTORY
    .filter((e) => e.file === file && e.family === family)
    .reduce((s, e) => s + (e.count || 1), 0);
}

// ============================================================================
// THE RATCHET: the count of family-matches in each file must not EXCEED what the
// inventory accounts for (a new coupling raises the count -> red), and every
// inventory entry must still be present (stale -> red).
// ============================================================================
test('#1732: no unclassified Windows-hostile source coupling', () => {
  const found = collectByFileFamily();
  const problems = [];
  for (const [key, info] of found) {
    const [file, family] = key.split(' ');
    const expected = expectedCount(file, family);
    if (info.count > expected) {
      const where = info.lines.map((l) => `      ${file}:${l.lineno}  ${l.text}`).join('\n');
      problems.push(
        `  ${file} [${family}]: ${info.count} match(es), inventory accounts for ${expected}.\n${where}`
      );
    }
  }
  if (problems.length) {
    assert.fail(
      `Unclassified Windows-hostile source coupling(s) -- more matches than the #1732 INVENTORY\n` +
      `accounts for. This is the class the card exists to catch (POSIX-valid, Windows-hostile,\n` +
      `invisible to every behavioural arm on this all-macOS fleet):\n${problems.join('\n')}\n\n` +
      `If a match is a REAL Windows bug: FIX it (prefer a platform-injectable function, see ${REF})\n` +
      `and card it per instance. If it is genuinely benign/macOS-only: add a classified INVENTORY row\n` +
      `(family + count + a one-line reason). Do NOT bump an existing row's count just to silence this.`
    );
  }
});

test('#1732: no stale INVENTORY entry (every classified site still exists at its count)', () => {
  // COUNT-AWARE, not a boolean: assert each row's `contains` occurs exactly
  // `count` times in the file's code. A boolean presence check leaves slack --
  // a row with count 2 (two byte-identical benign lines) lets you DELETE one and
  // ADD a hostile same-(file,family) match with zero net count change, evading
  // both this arm and the EXCEED arm. Occurrence-counting reds the deletion side
  // of that swap, so the two arms together leave no gap.
  const problems = [];
  for (const e of INVENTORY) {
    const code = codeText(e.file);
    const occ = code.split(e.contains).length - 1;
    const want = e.count || 1;
    if (occ !== want) {
      problems.push(`  ${e.file}  «${e.contains}»  found ${occ}, inventory count ${want}`);
    }
  }
  if (problems.length) {
    assert.fail(
      `${problems.length} INVENTORY multiplicity mismatch(es) -- a classified site was removed,\n` +
      `reshaped, or duplicated, so the inventory no longer describes the source:\n${problems.join('\n')}\n\n` +
      `Fix the row's count, or delete/add the row, so occurrences match. Do NOT bump a count to\n` +
      `absorb a NEW coupling -- that is the slack this check exists to remove.`
    );
  }
});

// ============================================================================
// POSITIVE PINS for the two known sites -- so this test independently red-guards
// a regression, belt-and-suspenders with each site's own dedicated pin.
// ============================================================================
test('#1732 pin: engine/github.js splits the gh override on path.delimiter, not a literal', () => {
  // codeText, NOT the raw file: github.js JSDoc literally NAMES `.split(path.delimiter)`
  // in a comment, so a raw match would pass on prose even if the code regressed.
  const code = codeText('engine/github.js');
  assert.match(code, /\.split\(path\.delimiter\)/,
    'engine/github.js must split AGENT_WORKFORCE_GH_CANDIDATES on path.delimiter (#1592). ' +
    `A hardcoded ':' breaks the Windows ';' override, invisible to every POSIX arm. See ${REF}.`);
  // Any hardcoded [:;] split/join in the CODE reds -- not anchored to `override.`,
  // so a regression that renames the variable is still caught. Same widened form
  // as the path-delimiter family (whitespace / limit-arg tolerant).
  assert.doesNotMatch(code, /\.(?:split|join)\(\s*(['"])[:;]\1\s*[,)]/,
    'engine/github.js splits/joins on a hardcoded path separator. Use path.delimiter (#1592).');
});

test('#1732 pin: engine/store.js dataRootFor joins with the platform it was asked about', () => {
  const code = codeText('engine/store.js');
  // The injectable joiner must be TAKEN and USED, not merely defined: the #1510
  // regression left `function joinerFor` defined and reverted the JOIN to the
  // ambient path, so `joinerFor(` alone is near-vacuous.
  assert.match(code, /const p = joinerFor\(platform\)/,
    'engine/store.js dataRootFor must take the platform-specific joiner: ' +
    `const p = joinerFor(platform) (#1510). See ${REF}.`);
  assert.match(code, /\bp\.join\(/,
    'engine/store.js dataRootFor must JOIN with p (the asked-about platform), not the ambient path (#1510).');
  // The #1510 bug shape: joining a DATA-ROOT arg with the ambient path.join. Anchored on the
  // data-root arg names so the legit path.join(root()/avatarsDir()/...) elsewhere -- which
  // operate on an already-resolved absolute root -- are not caught.
  assert.doesNotMatch(code, /path\.join\(\s*(?:home|e\.APPDATA|e\.AGENT_WORKFORCE_DATA)\b/,
    'engine/store.js dataRootFor joins a data-root arg with the AMBIENT path.join -- the #1510 bug. ' +
    'Use p.join from joinerFor(platform).');
});

test('#1776 pin: engine/securewrite.js handles O_NOFOLLOW vanishing on win32 undefined-safe', () => {
  // The exemplar for the fs-const-platform-flag family. On win32 O_NOFOLLOW is
  // undefined; a bare `... | fs.constants.O_NOFOLLOW` would silently drop the flag
  // AND, worse, the guard would be a no-op with nothing testing it. securewrite
  // captures the maybe-undefined constant and ORs it in undefined-safe as
  // `(NOFOLLOW || 0)`, so the open call is well-formed on every platform, and the
  // real protection is a platform-INDEPENDENT hand check (refuseSymlinkTarget),
  // pinned behaviourally in securewrite.test.js. This pin guards the source marker
  // of that fix, belt-and-suspenders with the family's inventory row.
  const code = codeText('engine/securewrite.js');
  assert.match(code, /NOFOLLOW\s*=\s*fs\.constants\.O_NOFOLLOW/,
    'engine/securewrite.js must capture the maybe-undefined O_NOFOLLOW into a named local (#1776). ' +
    'See docs/windows-source-coupling-1732.md.');
  assert.match(code, /\(\s*NOFOLLOW\s*\|\|\s*0\s*\)/,
    'engine/securewrite.js must OR O_NOFOLLOW in undefined-safe as (NOFOLLOW || 0), so the flag ' +
    'vanishing on win32 cannot malform the open flags (#1776).');
});

test('#1777 pin: engine/instructions.js backup write survives O_NOFOLLOW vanishing on win32', () => {
  // Same shape as the #1776 pin above, for the CLAUDE.md.previous backup open. Until
  // #1777 item 3 this site OR-ed fs.constants.O_NOFOLLOW in bare, so on win32 its
  // symlink guard silently disappeared. The behaviour is pinned in instructions.test.js
  // (with the flag dropped through the seam); this pins the source markers so a revert
  // to the bare OR reds here too.
  const code = codeText('engine/instructions.js');
  assert.match(code, /\(\s*NOFOLLOW\s*\|\|\s*0\s*\)/,
    'engine/instructions.js must OR O_NOFOLLOW in undefined-safe as (NOFOLLOW || 0) (#1777 item 3).');
  assert.match(code, /refuseSymlinkTarget\(\s*`\$\{file\}\.previous`\s*,\s*undefined\s*\)/,
    'engine/instructions.js must hand-check the backup path with refuseSymlinkTarget(..., undefined): '
    + 'on win32 it is the whole symlink defence (#1777 item 3).');
  assert.doesNotMatch(code, /\|\s*fs\.constants\.O_NOFOLLOW\b/,
    'a bare `| fs.constants.O_NOFOLLOW` vanishes on win32; capture it and OR it in as (NOFOLLOW || 0).');
});

// ============================================================================
// #570: THE AUDIT'S OWN PLATFORM GUARD.
//
// The ratchet above joins its scan against INVENTORY on a repo-relative path
// STRING. That join silently produced nothing on Windows for every classified
// file (path.join emits '\' there, the inventory is written with '/'), which
// turned the whole audit off on the only platform it is about -- while staying
// green here. Two arms, because one of them cannot see it:
//
//   1. a BEHAVIOURAL invariant that every inventory row is actually reachable by
//      the scanner. It is the property that broke; it runs everywhere.
//   2. a SOURCE PIN, because arm 1 passes on macOS both before and after the
//      fix -- path.join and '/' are the same string here. Only reading the code
//      can catch a re-introduction from a Mac. Same reasoning as
//      win32-separator-guard.test.js, and the same reason #2183 needed one.
// ============================================================================

test('#570: every INVENTORY row names a file the scanner actually yields', () => {
  const yielded = new Set(productFiles());
  const orphans = [...new Set(INVENTORY.map((e) => e.file))].filter((f) => !yielded.has(f));
  assert.deepEqual(orphans, [],
    'an inventory row whose file the scanner never yields can never be matched, so every\n'
    + 'coupling in that file reads as UNCLASSIFIED. On Windows this was true of ALL of them\n'
    + 'at once (path.join built "engine\\\\status.js"; the inventory says "engine/status.js").\n'
    + 'Orphans: ' + JSON.stringify(orphans));
});

test('#570: the scanner builds its inventory key with "/" and never the host separator', () => {
  // Arm 2: a SOURCE pin. On macOS path.join(prefix, name) === prefix + '/' + name,
  // so arm 1 and every behavioural check pass whether or not this regresses. The
  // only way to see it from here is to read the code that builds the key.
  const src = fs.readFileSync(__filename, 'utf8');
  const pushes = src.split('\n')
    .map((line, i) => ({ lineno: i + 1, line }))
    .filter(({ line }) => /files\.push\(/.test(line) && !/^\s*(\/\/|\*)/.test(line));
  assert.ok(pushes.length > 0, 'the scanner still pushes keys somewhere (this pin has not gone stale)');
  const hostJoined = pushes.filter(({ line }) => /path\.(join|sep|resolve)/.test(line));
  assert.deepEqual(hostJoined.map((p) => `${p.lineno}: ${p.line.trim()}`), [],
    'a key pushed through path.join/sep/resolve carries the HOST separator, which matches\n'
    + 'the forward-slash INVENTORY on macOS and nowhere else. Build it with relKey().');
  // And the built keys themselves, whatever platform this runs on.
  const bad = productFiles().filter((f) => f.includes('\\'));
  assert.deepEqual(bad, [], 'no key carries a backslash');
});
