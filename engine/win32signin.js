'use strict';
/**
 * The Claude sign-in on Windows: `claude auth login --claudeai` over plain pipes.
 *
 * 🛑 WHY THIS EXISTS. On the Mac, `engine/connect.js` runs the sign-in inside a tmux
 * session and reads the screen with `capture-pane`. Windows has no tmux, so that
 * launch dies with ENOENT. This module is the Windows `signinHost`: the same five
 * operations connect.js's driver asks of tmux (open, capture, sendCode, sendEnter,
 * kill), done with a child process whose pipes we hold.
 *
 * 🔑 WHY PIPES ARE ENOUGH, MEASURED FROM THE BINARY, NOT A LIVE RUN. The Windows
 * `claude.exe` 2.1.270 carries two sign-in programs. Bare `claude` and `/login` are
 * a full-screen Ink UI that needs raw mode and throws on a pipe. `claude auth login`
 * is plain text: it prints "Opening browser to sign in…", then
 * "Paste code here if prompted > ", reads the pasted code with
 * `readline.createInterface({input: process.stdin})`, prints "Login successful." and
 * exits 0, or writes "Login failed: …" to stderr and exits 1. Those texts are what
 * connect.js's `classifyPane` already recognises. (Design:
 * `kosmos-scripts/win32-claude-signin-design.md`, option (e).) 📌 L-1 (#3288) then
 * watched it live on 2.1.277 through this host: the texts held (with an extra
 * "If the browser didn't open, visit: <link>" line before the prompt), the stdin paste
 * is read, and a closed stdin alone does NOT end the program (kill() does, and so does
 * the death of the node process that started it). connect.js's
 * `WINDOWS_SIGNIN_HOST_ENABLED` switches this host on.
 *
 * 📌 SENSITIVE VALUES. The pasted code goes to stdin and nowhere else: never on a
 * command line (the Mac's `send-keys` does put it on tmux's) and never in a result
 * this module returns. What a program ECHOES back is redacted as `redactSentPieces`
 * and `createTextKeeper` describe, with the limits they state. Captured output lives
 * in memory only, is never logged, and has `sk-ant-…` tokens redacted before the
 * 64 KB cap.
 */

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const liveExecution = require('./live-execution');
const childenv = require('./childenv');

/**
 * The arguments, always. On Windows the sign-in is `auth login` whatever
 * connect.js's `needsLogin` says, because the other program (bare `claude`) needs a
 * console this host does not have. `--claudeai` picks the subscription login and
 * skips the method chooser, the same choice the Mac makes for a needsLogin flow.
 */
const SIGNIN_ARGS = Object.freeze(['auth', 'login', '--claudeai']);

/**
 * How much of the sign-in's output is kept, in characters; the oldest text goes
 * first. `auth login` prints a few hundred characters on a normal run (a browser
 * line, the prompt, a result, perhaps a URL), so 64 KB keeps any real run whole
 * with two orders of magnitude to spare, while a CLI stuck printing in a loop
 * cannot grow the board's memory without bound.
 */
const SIGNIN_OUTPUT_LIMIT_CHARS = 64 * 1024;

/**
 * How many stderr lines a dead sign-in reports. Twelve is what connect.js's
 * `tailOf` shows on the stuck card, so the host hands over no more than the card
 * can use.
 */
const STDERR_TAIL_LINES = 12;

/**
 * How long after the program EXITS we wait for its pipes to close before treating
 * it as finished anyway. Normally 'close' follows 'exit' at once. ⚠️ But a process
 * `auth login` starts to open the browser can inherit the pipe handles and hold
 * them open for as long as the browser runs, and then 'close' would never come
 * while the driver waits on a login that already ended. One second is far longer
 * than a real flush and far shorter than the driver's 3 second capture-failure
 * bound. Whether this happens at all is an L-1 measurement.
 */
const EXIT_PIPE_GRACE_MS = 1000;

/**
 * The shortest piece of a sent code that is redacted on its own. A code is
 * `<code>#<state>` and each half is a long random string, so either half appearing
 * in the output is the code leaking. Eight characters keeps a stray short fragment
 * (a code with a two-letter half, say) from blanking ordinary words all over the
 * screen, while every half a real OAuth code has is far longer.
 */
const SENT_FRAGMENT_MIN_CHARS = 8;

/**
 * The shortest partial of a sent piece masked where text was CUT: the start of the
 * kept text (the 64 KB cap, or a long line committed early) and the end of a line
 * still arriving. Four random characters reveal next to nothing about a code of dozens;
 * masking shorter edges would keep blanking ordinary text that happens to match.
 */
const SENT_PARTIAL_MIN_CHARS = 4;

/**
 * Every redaction this module writes contains this, so a reader of captured text
 * (connect.js's URL extraction) can tell a value that was redacted from one that
 * was not.
 */
const REDACTION_MARKER = '[redacted';
const SENT_REPLACEMENT = '[redacted code]';

/**
 * What `auth login` writes to stderr when a pasted line is not `<code>#<state>`
 * (read from the binary: `process.stderr.write("Invalid code…")`). After a send it is
 * the one signal that the code was refused and the prompt is waiting again.
 */
const INVALID_CODE_PATTERN = /Invalid code/i;

/**
 * Script launchers a directly started program cannot be. Without a shell, Windows
 * starts only program files: a `claude.cmd` fails with EINVAL, a `.ps1` with EFTYPE,
 * and an extensionless path whose only sibling is a script fails with ENOENT.
 */
const SCRIPT_EXTENSIONS = Object.freeze(['.cmd', '.bat', '.ps1']);
const SCRIPT_START_ERRORS = Object.freeze(['ENOENT', 'EINVAL', 'EFTYPE']);
const PROGRAM_EXTENSION = '.exe';

const SCRIPT_ONLY_BECAUSE = 'Kosmos cannot start the copy of Claude Code on this computer by itself';

/**
 * PowerShell's single-quote characters: the ASCII one and the four typographic ones it also
 * reads as quotes. Inside a single-quoted string each is written twice to stand for itself,
 * and nothing else is special there (`$` and the backtick are literal), which is why the line
 * below single-quotes the path rather than double-quoting it.
 */
const POWERSHELL_SINGLE_QUOTES = /['\u2018\u2019\u201A\u201B]/g;

/**
 * What PowerShell's `&` still reads as wildcard syntax in a path, even inside single quotes: `[`
 * and `]` open a character class, and a backtick escapes the character after it. A path holding a
 * bracket has all three backtick-escaped; a path with no bracket is left alone.
 *
 * MEASURED, Windows PowerShell 5.1.26100, a stand-in claude.exe that records its own path, in
 * real folders, each case with ONE decoy sibling (two matching decoys make PowerShell fall back
 * to the literal path and hide the match):
 *   - brackets unescaped: 9 of 20 bracket paths ran a sibling or nothing (`z[a-c]` ran `zb`,
 *     `[s]tart` ran `start`, and a lone `a[b` is an invalid pattern that runs nothing);
 *   - only `[` and `]` escaped: 3 of 20 failed, every one with a backtick beside a bracket;
 *   - backtick, `[` and `]` escaped: 20 of 20 exact (a backtick before, after or doubled beside
 *     a class, `'` and U+2019 beside one, classes in two segments, at a segment's start or end,
 *     matching nothing, nested, and a lone `[` or `]`);
 *   - all 30 bracket-free paths (quotes, `$`, backticks, `%`, `&`, non-BMP) were exact with no
 *     escaping, so those lines stay the form already verified.
 */
const POWERSHELL_WILDCARD_SYNTAX = /[`[\]]/g;
const POWERSHELL_WILDCARD_CLASS = /[[\]]/;

/**
 * The line a person pastes into PowerShell to sign Claude Code in, naming `programPath` exactly
 * and running the arguments Kosmos's own sign-in runs (SIGNIN_ARGS; `--claudeai` skips the
 * login-method chooser, #1937): `& '<path>' auth login --claudeai`. Every PowerShell single-quote
 * character is doubled, then a path holding a bracket is wildcard-escaped (see above). Null when
 * there is no path, or one that cannot be written on a single line.
 */
function powershellCommandToSignInClaude(programPath) {
  const given = typeof programPath === 'string' ? programPath : '';
  if (!given || /[\r\n\0]/.test(given)) return null;
  let quoted = given.replace(POWERSHELL_SINGLE_QUOTES, (quote) => quote + quote);
  if (POWERSHELL_WILDCARD_CLASS.test(given)) quoted = quoted.replace(POWERSHELL_WILDCARD_SYNTAX, (mark) => '`' + mark);
  return "& '" + quoted + "' " + SIGNIN_ARGS.join(' ');
}

/**
 * The stuck card's PowerShell line for a Claude Code file this PC would run, or null. Only a file
 * Kosmos's own sign-in would start gets one: programFileFor's program file, and never a script
 * by SCRIPT_EXTENSIONS. A person pasting `& '<...>\claude.cmd'` runs cmd.exe, which expands
 * `%VAR%` and splits at `&` in the path (measured: a .cmd under `100%USERNAME%` ran nothing and
 * one under `Tom & Jerry` got a cut-off path), so a script-only install is shown the install card.
 */
function signinLineForClaudeFile(claudeFile) {
  if (typeof claudeFile !== 'string' || !claudeFile) return null;
  const file = programFileFor(claudeFile);
  if (onlyAScriptIsThere(file)) return null;
  return powershellCommandToSignInClaude(file);
}

/** Anthropic credentials (API keys and OAuth tokens) all start this way. */
const SECRET_PATTERN = /sk-ant-[\w-]+/g;
const SECRET_REPLACEMENT = 'sk-ant-[redacted]';

/* Terminal escape sequences: CSI (colours, cursor moves), OSC (titles, hyperlinks,
   ended by BEL or ST, or by the end of the text when it is still arriving), a CSI
   cut off at the end of the text, and the two-byte escapes. */
const TERMINAL_ESCAPES = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\|$)|\x1b\[[0-?]*[ -/]*$|\x1b[@-Z\\-_]?/g;
/* Control characters left once escapes are gone; newline and tab stay. */
const CONTROL_CHARACTERS = /[\x00-\x08\x0b-\x1f\x7f]/g;
/* A character that can never be part of a token, so cutting after it never splits one. */
const NON_TOKEN_CHARACTER = /[^\w-]/g;

function redactSecrets(text) {
  return String(text || '').replace(SECRET_PATTERN, SECRET_REPLACEMENT);
}

/**
 * Screen text from raw program output: escapes stripped, CRLF and a lone CR each
 * turned into LF (a CR alone is a redraw of the same line, which a pane would show
 * as the newer text; keeping both as lines is safe because `classifyPane` reads the
 * furthest state), other control characters dropped, secrets redacted.
 */
function normaliseSignInText(raw) {
  return redactSecrets(String(raw || '')
    .replace(TERMINAL_ESCAPES, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(CONTROL_CHARACTERS, ''));
}

function keepNewest(text, limit) {
  return text.length > limit ? text.slice(text.length - limit) : text;
}

/**
 * The strings a sent code could leak as: the whole code, and each `#` half of at
 * least SENT_FRAGMENT_MIN_CHARS. Longest first, so the whole code is replaced before
 * its halves are looked for.
 */
function sentFragmentsOf(code) {
  const whole = String(code || '');
  const pieces = [whole, ...whole.split('#')].filter((p) => p.length >= SENT_FRAGMENT_MIN_CHARS);
  return [...new Set(pieces)].sort((a, b) => b.length - a.length);
}

/** Every whole occurrence of a sent piece, replaced. */
function redactSentPieces(text, pieces) {
  let out = String(text || '');
  for (const piece of pieces) out = out.split(piece).join(SENT_REPLACEMENT);
  return out;
}

/**
 * Sign-in screen text as it may be kept or shown: Anthropic credentials and every whole sent piece replaced. The ONE
 * cleaning on every platform: this module's `capture()` uses it on its screen, and connect.js's `stuckTail` uses it on
 * the last lines it keeps (never on the tmux capture itself, which the driver reads a wrapped link out of). Safe to
 * apply twice.
 */
function cleanCaptured(text, pieces) {
  return redactSentPieces(redactSecrets(text), pieces || []);
}

/** A suffix of a sent piece (SENT_PARTIAL_MIN_CHARS or longer) at the very start, masked. */
function maskLeadingSentPartial(text, pieces) {
  let out = String(text || '');
  for (const piece of pieces) {
    for (let len = piece.length - 1; len >= SENT_PARTIAL_MIN_CHARS; len--) {
      if (out.startsWith(piece.slice(piece.length - len))) { out = SENT_REPLACEMENT + out.slice(len); break; }
    }
  }
  return out;
}

/** A prefix of a sent piece (SENT_PARTIAL_MIN_CHARS or longer) at the very end, masked. */
function maskTrailingSentPartial(text, pieces) {
  let out = String(text || '');
  for (const piece of pieces) {
    for (let len = piece.length - 1; len >= SENT_PARTIAL_MIN_CHARS; len--) {
      if (out.endsWith(piece.slice(0, len))) { out = out.slice(0, out.length - len) + SENT_REPLACEMENT; break; }
    }
  }
  return out;
}

/**
 * One line of a segment, masked as a place a sent piece can be WRAPPED: a line that is
 * wholly an interior piece of a sent code (SENT_FRAGMENT_MIN_CHARS or longer), or else
 * a suffix of one where the line starts and a prefix of one where it ends
 * (SENT_PARTIAL_MIN_CHARS or longer). A trailing CR is kept and ignored.
 */
function maskSentLine(line, pieces) {
  const cr = line.endsWith('\r') ? '\r' : '';
  const body = cr ? line.slice(0, -1) : line;
  if (body.length >= SENT_FRAGMENT_MIN_CHARS && pieces.some((piece) => piece.includes(body))) {
    return SENT_REPLACEMENT + cr;
  }
  return maskTrailingSentPartial(maskLeadingSentPartial(body, pieces), pieces) + cr;
}

/**
 * A segment of text about to be kept or shown: every whole piece, then every LINE
 * BOUNDARY treated as a cut edge. A program that wraps an echoed code across lines
 * leaves no whole piece to find, so each line is masked on its own (maskSentLine).
 * Each committed line's end is checked when it commits, so a wrap that straddles two
 * pushes is caught at both halves: the prefix when the first line commits, the suffix
 * as the first line of the next segment.
 */
function maskSentPieces(text, pieces) {
  if (!pieces.length) return text;
  return redactSentPieces(text, pieces).split('\n').map((line) => maskSentLine(line, pieces)).join('\n');
}

/**
 * An accumulating screen, like a tmux pane that never scrolls away.
 *
 * ⚠️ NORMALISED A WHOLE LINE AT A TIME. A chunk boundary can fall inside an escape
 * sequence, between a CR and its LF, or inside a token. Committed text is always cut
 * at a newline, and the unfinished last line is normalised afresh on every read, so
 * none of those is ever processed in halves.
 *
 * 🔑 WHAT IS REDACTED, AND WHERE. `sk-ant-` tokens, and the pieces `sentPieces()`
 * returns when the text is committed or read, are replaced BEFORE the cap, so the cap
 * cuts through a redaction marker, never through a secret. Every line boundary counts
 * as a cut edge (maskSentPieces), as do the start of the kept text after the cap or
 * an early commit and the end of the line still arriving. Masked at each: a line-ending
 * prefix or line-starting suffix of a sent piece of SENT_PARTIAL_MIN_CHARS (4) or more,
 * and a whole line that is an interior piece of a sent code of SENT_FRAGMENT_MIN_CHARS
 * (8) or more.
 * ⚠️ NOT GUARANTEED: an interior fragment shorter than 8 characters on a line of its
 * own; a partial shorter than 4 at an edge; an interior fragment sharing its line with
 * other text (it is neither the whole line nor at an edge); and a piece echoed in text
 * committed BEFORE the code was sent (the host's capture covers that case for whole
 * pieces).
 *
 * 🛑 A LINE THAT OUTGROWS THE LIMIT is committed at its last non-token character, so
 * no `sk-ant-` token is split; if it has none, it is dropped whole. Failing closed on
 * text the redactor cannot delimit is the Sensitive values convention.
 */
function createTextKeeper(limit, sentPieces) {
  const piecesNow = typeof sentPieces === 'function' ? sentPieces : () => [];
  let kept = '';
  let partial = '';
  const protectSegment = (text) => maskSentPieces(text, piecesNow());
  const protectHead = (text) => maskLeadingSentPartial(text, piecesNow());
  const commit = (raw) => { kept = protectHead(keepNewest(kept + protectSegment(normaliseSignInText(raw)), limit)); };
  return {
    push(chunk) {
      const raw = partial + String(chunk);
      const lastNewline = raw.lastIndexOf('\n');
      if (lastNewline >= 0) {
        commit(raw.slice(0, lastNewline + 1));
        partial = raw.slice(lastNewline + 1);
      } else {
        partial = raw;
      }
      if (partial.length > limit) {
        let cut = -1;
        for (const m of partial.matchAll(NON_TOKEN_CHARACTER)) cut = m.index;
        if (cut >= 0) {
          commit(partial.slice(0, cut + 1));
          partial = partial.slice(cut + 1);
        }
        if (partial.length > limit) {
          kept = keepNewest(kept + '[output too long to read was dropped]\n', limit);
          partial = '';
        }
      }
    },
    text() {
      return protectHead(keepNewest(kept + protectSegment(normaliseSignInText(partial)), limit));
    },
  };
}

/**
 * The file to start for a resolved Claude path. The resolver names the vendor's
 * extensionless `~\.local\bin\claude`; on Windows the program on disk is
 * `claude.exe`, so that is named outright rather than left to the loader's search.
 */
function programFileFor(bin) {
  const given = String(bin || 'claude');
  if (path.win32.extname(given)) return given;
  try { if (fs.existsSync(given + PROGRAM_EXTENSION)) return given + PROGRAM_EXTENSION; } catch { /* fall through to the name as given */ }
  return given;
}

/** Is the file we tried a script, or the only thing at its path a script? */
function onlyAScriptIsThere(bin) {
  const ext = path.win32.extname(String(bin)).toLowerCase();
  if (ext) return SCRIPT_EXTENSIONS.includes(ext);
  return SCRIPT_EXTENSIONS.some((e) => { try { return fs.existsSync(String(bin) + e); } catch { return false; } });
}

/* The spawn seam. Tests replace it; nothing else does. The same shape as
   `win32launch.setSpawn`. */
let spawnFn = null;
function setSpawn(fn) { spawnFn = typeof fn === 'function' ? fn : null; }

/**
 * 🛑 KOSMOS OPENS THE SIGN-IN PAGE ITSELF; CLAUDE'S OWN OPENER IS TOLD TO DO NOTHING
 * (#3288: L-1, then review).
 *
 * `auth login` opens its page with `rundll32 url,OpenURL <link>`, or with the program
 * named in `BROWSER`, as ITS OWN non-detached child. Both are wrong on Windows,
 * MEASURED on Windows 11 with claude.exe 2.1.277, started from a task shaped like the
 * board's (`conhost --headless`, interactive logon):
 *   - with no browser window open, the rundll32 path showed nothing, 0 of 6;
 *   - `BROWSER=<the browser's program>` fixed that, but a browser that was not already
 *     running then starts INSIDE claude's kill-on-close job: with Edge fully closed
 *     it came up parented by claude.exe, in a job, and the whole browser died when
 *     the sign-in was killed. Chrome, Firefox or Brave started cold would die the same
 *     way whenever claude ends (success, cancel, retry, the 15-minute limit).
 *
 * So claude gets `BROWSER` = where.exe (or, kosmos#9481 below, a program that only hands the link back), which rejects a link as an invalid pattern in
 * about 30 ms and touches nothing (MEASURED: no tab, no window, and the sign-in carries
 * on). Any BROWSER the environment had is replaced: this child exists only to sign in,
 * and a browser it started would be killed with it.
 *
 * Kosmos then opens the page itself: `rundll32 url.dll,FileProtocolHandler <link>`,
 * detached, no shell, so the person's default browser starts outside the board's job and
 * outlives the sign-in and the board. MEASURED from the board-shaped task with Edge fully
 * closed: 3 of 3 opened, where `explorer.exe <link>` opened 0 of 3 and left a COM
 * "factory" explorer running after every call; and a real sign-in opened this way kept
 * its browser through claude's exit and the board-shaped node's death.
 *
 * WHICH LINK. claude prints only the manual link (redirect to platform.claude.com, which
 * shows a code to paste). The automatic one differs ONLY in `redirect_uri`
 * (`http://localhost:<port>/callback`; claude.exe's own link builder, read from the
 * binary), so Kosmos rebuilds it from the printed link and the port the program listens
 * on. When the port cannot be found, the manual link is opened instead, and the pasted
 * code finishes the sign-in (L-1 (iv)).
 *
 * 🛑 THE PRINTED LINK CAN BE ONE KOSMOS CANNOT REBUILD, AND IT IS STILL OPENED (kosmos#9469). Claude Code 2.1.332 prints
 * `https://claude.ai/oauth/authorize?<one token>`, with no redirect_uri (MEASURED on Windows 11, 2026-11-30). A link
 * with no redirect_uri used to be refused here, so on Windows nothing opened and nothing said so. It is opened as it
 * was printed, and the pasted code finishes the sign-in.
 *
 * kosmos#9481: FIRST, THE FULL LINK CLAUDE GIVES ITS OPENER. Where the build has bin\kosmos.exe, BROWSER names it instead of
 * where.exe, and it hands that link back (engine/signinlink.js). It is opened as it is: it already names Claude's own
 * localhost port, so the sign-in finishes by itself. When none arrives within CATCH_WAIT_MS of the printed link, the
 * printed one is opened as above.
 */
const NO_OP_OPENER = path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'where.exe');
const SIGNIN_LINK_HOSTS = Object.freeze(['claude.com', 'claude.ai']);
/* Whether a sign-in link finishes by itself: its one redirect_uri is a callback on this computer. */
function finishesByItself(link) {
  try {
    const all = new URL(link).searchParams.getAll('redirect_uri');
    const r = all.length === 1 && new URL(all[0]);
    return Boolean(r && r.protocol === 'http:' && r.hostname === 'localhost' && r.port && !r.username && !r.password && r.pathname === '/callback');
  } catch { return false; }
}
const CATCH_WAIT_MS = 6000;   // kosmos#9481: how long after the printed link the opener's own is waited for (a cold first one took 3.1 s on a hosted runner, a warm one 0.5 s)
let catchWaitMs = CATCH_WAIT_MS;
function setCatchWaitForTests(ms) { catchWaitMs = Number.isFinite(ms) ? ms : CATCH_WAIT_MS; }
const CODE_PROMPT = /Paste code here/i;
const PRINTED_LINK = /https:\/\/\S*\/oauth\/authorize\S*(?=\s)/;
/* The link rides on rundll32's raw command line, where a quote, a comma or whitespace could
   change what is parsed; a link from claude has none, and one that does is not opened (the
   page's own link still works). */
const UNSAFE_ON_COMMAND_LINE = /[,"\s]/;

/** The sign-in link to open: the automatic one when `port` is known and the printed one names a redirect_uri to put it in,
    else the printed one. Null when it is not Claude's. */
function signinLinkToOpen(printedLink, port) {
  let u;
  try { u = new URL(String(printedLink || '')); } catch { return null; }
  const host = u.hostname.toLowerCase();
  if (u.protocol !== 'https:' || !SIGNIN_LINK_HOSTS.some((h) => host === h || host.endsWith('.' + h))) return null;
  if (!/\/oauth\/authorize$/.test(u.pathname)) return null;
  if (u.searchParams.has('redirect_uri') && Number.isInteger(port) && port > 0 && port < 65536) u.searchParams.set('redirect_uri', 'http://localhost:' + port + '/callback');
  const link = u.toString();
  return UNSAFE_ON_COMMAND_LINE.test(link) ? null : link;
}

/**
 * The loopback TCP ports `pid` listens on, from `netstat -ano`. Matched on the columns,
 * not the state word, which Windows translates; a listening socket's remote end is
 * `0.0.0.0:0` or `[::]:0`.
 */
function parseListeningLoopbackPorts(netstatText, pid) {
  const ports = new Set();
  for (const line of String(netstatText || '').split(/\r?\n/)) {
    const m = line.match(/^\s*TCP\s+(127\.0\.0\.1|\[::1\]):(\d+)\s+(0\.0\.0\.0:0|\[::\]:0)\s+.*?(\d+)\s*$/i);
    if (m && Number(m[4]) === pid) ports.add(Number(m[2]));
  }
  return [...ports];
}

function listeningLoopbackPorts(pid) {
  return new Promise((resolve) => {
    require('node:child_process').execFile('netstat.exe', ['-ano'], { windowsHide: true, timeout: 5000, maxBuffer: 8 * 1024 * 1024 },
      (err, stdout) => resolve(err ? [] : parseListeningLoopbackPorts(stdout, pid)));
  });
}

/* The rundll32 launch that opens a link: [command, args, options]. kosmos#5895: the browser it starts inherits
   rundll32's environment (measured), so it gets the person's own environment from the registry (childenv.winPersonEnv,
   kosmos#8369; childenv.winOpenerEnv's list when that cannot be read), never the board's whole environment (its tokens
   among it), the same as the company sign-in opener (remote.js runCompanyOpener).
   Every caller of openInDefaultBrowser gets it: the Claude and OpenAI sign-ins here and in openaiaccounts.js, and
   the Antigravity (Google) sign-in in win32agysignin.js. */
function browserOpenCommand(link, env) {
  const src = env || process.env;
  // kosmos#8369: the person's own environment, from the registry (childenv.winPersonEnv; the list if it cannot be read)
  return [...childenv.winUrlOpener(link, src), { detached: true, stdio: 'ignore', windowsHide: false, env: childenv.winPersonEnv(src) }];
}

/* kosmos#9469: what happened to the sign-in page, for the board log. Never the link, or any part of it that is not
   already fixed text: it is a live sign-in. Before this every failure was silent, so a dead end on a person's screen
   left nothing to read. */
let sayFn = (line) => console.error(line);
function setSay(fn) { sayFn = typeof fn === 'function' ? fn : (line) => console.error(line); }
function saySignin(line) { try { sayFn('claude sign-in page: ' + line); } catch { /* a log line never breaks a sign-in */ } }

/** Open a link in the default browser, outside this process tree. Never throws. */
function openInDefaultBrowser(link, said = null) {
  // kosmos#8369: the person's environment is read first, without blocking the board; browserOpenCommand then finds it
  // cached (childenv.winPersonEnvAsync never rejects).
  childenv.winPersonEnvAsync(process.env).then(() => {
    try {
      const child = spawn(...browserOpenCommand(link));
      child.on('error', (e) => { if (said) said('the opener did not start (' + ((e && e.code) || 'unknown error') + ')'); /* the page's own link is the fallback */ });
      if (said) child.on('exit', (code) => said('the opener ended with code ' + code + ' (0 does not show that a browser appeared)'));
      child.unref();
    } catch (e) { if (said) said('the opener did not start (' + ((e && e.code) || 'unknown error') + ')'); /* the page's own link is the fallback */ }
  });
}

/* Seams. With the spawn seam set and these not, nothing is opened and netstat is not run. */
let openerFn = null;
let portFinderFn = null;
let catcherFn = null;   // kosmos#9481
function setLinkCatcher(fn) { catcherFn = typeof fn === 'function' ? fn : null; }
function setBrowserOpener(fn) { openerFn = typeof fn === 'function' ? fn : null; }
function setPortFinder(fn) { portFinderFn = typeof fn === 'function' ? fn : null; }

/** claude's own opener, told to do nothing: every BROWSER key (any case) replaced by one. */
function withNoOpOpener(env) {
  for (const k of Object.keys(env)) if (k.toUpperCase() === 'BROWSER') delete env[k];
  env.BROWSER = NO_OP_OPENER;
  return env;
}

const PORT_TRIES = 5;
const PORT_RETRY_MS = 200;

function startFailure(error, bin) {
  const code = (error && error.code) || 'unknown error';
  let because = 'Kosmos could not start the Claude sign-in on this computer';
  /* ENOENT beside a script, and EINVAL or EFTYPE on one, are one situation: Claude Code
     is installed, as something this host cannot start without a shell. Saying "could
     not find Claude Code" there would contradict the stuck card's own offer to run it.
     A broken `.exe` also fails EFTYPE, and is not a script, so it keeps the general
     sentence. */
  if (SCRIPT_START_ERRORS.includes(code) && onlyAScriptIsThere(bin)) because = SCRIPT_ONLY_BECAUSE;
  else if (code === 'ENOENT') because = 'Kosmos could not find Claude Code to run its sign-in';
  return {
    ok: false,
    stdout: '',
    /* The code only, never the message: a spawn error message repeats the command
       line and the environment is not ours to echo. */
    stderr: redactSecrets('claude auth login did not start (' + code + ')'),
    because,
  };
}

/**
 * One sign-in host. connect.js makes one and keeps it; each `open` replaces the
 * program the previous one started.
 */
/**
 * Once the program has printed its link, open the sign-in page (see "KOSMOS OPENS THE
 * SIGN-IN PAGE ITSELF"). At most once per program, and never for a program that has
 * already been replaced or stopped. Under the spawn seam with no opener seam, nothing.
 */
function openSigninPageOnce(session) {
  const m = session.screen.text().match(PRINTED_LINK);
  if (m) openSigninPage(session, m[0]);
}

/* `printed`: the link on the program's screen, or null when its opener's link came and no printed one was recognised. */
function openSigninPage(session, printed) {
  if (session.pageOpened || session.noOpener) return;
  session.pageOpened = true;
  const opener = openerFn || (spawnFn ? null : openInDefaultBrowser);
  const findPorts = portFinderFn || (spawnFn ? null : listeningLoopbackPorts);
  if (!opener) return;
  (async () => {
    // kosmos#9481: the opener's link, when it is one that finishes by itself.
    let caught = session.caught;
    if (!caught && session.catcher) {
      let timer = null;
      caught = await Promise.race([session.catcher.link, new Promise((r) => { timer = setTimeout(() => r(null), catchWaitMs); })]);
      clearTimeout(timer);
    }
    if (session.catcher) session.catcher.close();
    const full = caught ? signinLinkToOpen(caught, null) : null;
    const usable = full && finishesByItself(full);
    let port = null;
    for (let i = 0; !usable && findPorts && i < PORT_TRIES && port === null; i++) {
      let ports = [];
      try { ports = await findPorts(session.child && session.child.pid); } catch { ports = []; }
      if (ports.length === 1) port = ports[0];
      else if (i < PORT_TRIES - 1) await new Promise((r) => setTimeout(r, PORT_RETRY_MS));
    }
    // kosmos#8369: the person's environment is read before the check below, so a sign-in that ended during that
    // read never opens its page (the opener then finds it cached).
    if (opener === openInDefaultBrowser) await childenv.winPersonEnvAsync(process.env);
    if (session.killed || session.closed) return;
    if (session.catcher && !usable) saySignin(caught ? 'Claude gave its opener another kind of link' : 'no link came from Claude\'s opener in ' + catchWaitMs + ' ms');
    const link = usable ? full : signinLinkToOpen(printed, port);
    session.pageOpenedWith = !link ? 'none' : finishesByItself(link) ? 'localhost' : 'printed';
    if (!link) { saySignin('not opened: Claude printed a link Kosmos does not open'); return; }
    saySignin('opening ' + (session.pageOpenedWith === 'localhost' ? 'the link that finishes by itself' : 'the link Claude printed, which shows a code to paste'));
    opener(link, saySignin);
  })().catch(() => { /* the page's own link is the fallback */ });
}

function createSigninHost() {
  let current = null;
  let stops = 0;   // kosmos#9481: open() waits for its pipe before it starts the program, and a stop can come in that wait

  async function kill() {
    stops += 1;
    const session = current;
    current = null;
    if (!session || session.killed) return;
    session.killed = true;
    if (session.catcher) session.catcher.close();
    /* Stdin first: `auth login` is a readline loop, and a closed input is the polite
       way to end it. The kill is what guarantees it. */
    try { if (session.child.stdin && !session.child.stdin.destroyed) session.child.stdin.end(); } catch { /* already gone */ }
    try { session.child.kill(); } catch { /* already exited */ }
  }

  async function open(launch) {
    await kill();
    const asOf = stops;
    const spec = launch || {};
    const bin = programFileFor(spec.claudeBin);
    /* Convention 3: a real program starts only in a process that armed live
       execution (server.js's real start) or under a test's spawn seam. In a test
       process with neither, refuseOrWarn throws, surfacing the missing seam. */
    if (!spawnFn && !liveExecution.liveExecutionAllowed()) {
      liveExecution.refuseOrWarn('win32signin', bin, SIGNIN_ARGS);
      return {
        ok: false,
        stdout: '',
        stderr: 'this board has not been allowed to run programs, so the sign-in was not started',
        because: 'Kosmos could not start the Claude sign-in on this computer',
      };
    }
    /* childEnv strips the markers that would make this a child session, deletes
       KOSMOS_AGENT_TOKEN, and sets CLAUDE_CONFIG_DIR to the account's folder or
       DELETES it for the default account (#1922: absent is not unset). Required here,
       not at the top: win32launch pulls in modules that fix data roots at require time. */
    const env = withNoOpOpener(require('./win32launch').childEnv(process.env, null, spec.launchDir || null, null));
    /* kosmos#9481. Not for a remote-started sign-in, which opens nothing; under the spawn seam only with its own seam. */
    let catcher = null;
    if (!spec.noOpener && (catcherFn || !spawnFn)) {
      try {
        const signinlink = require('./signinlink');
        catcher = await (catcherFn ? catcherFn() : signinlink.listen({ program: signinlink.openerProgram() }));
      } catch { catcher = null; /* the printed link is the fallback */ }
    }
    if (stops !== asOf) {
      if (catcher) catcher.close();
      return { ok: false, stdout: '', stderr: 'the sign-in was stopped before it started' };
    }
    if (catcher) Object.assign(env, catcher.env);
    const session = {
      child: null,
      screen: null,
      stderr: null,
      /* Set by sendCode: the screen since the last code went in, and whether the
         program's answer to it is still pending (see capture). */
      sinceSend: null,
      stderrSinceSend: null,
      awaitingVerdict: false,
      sentFragments: [],
      closed: false,
      exitCode: null,
      signal: null,
      drained: false,
      killed: false,
      /* #8741: a sign-in started from a remote session (Kosmos+, from a laptop or phone)
         opens nothing on this computer, where nobody is looking. The page offers the
         printed link (the manual one: it shows a code), the person signs in on their own
         device and pastes the code, and sendCode finishes it. claude's own opener is
         the no-op then, so with this set no tab opens at all. */
      noOpener: Boolean(spec.noOpener),
      catcher,
      caught: null,   // the link that came through it
      noLinkSaid: false,   // kosmos#9469: "no link recognised" was logged
    };
    const sentPieces = () => session.sentFragments;
    session.screen = createTextKeeper(SIGNIN_OUTPUT_LIMIT_CHARS, sentPieces);
    session.stderr = createTextKeeper(SIGNIN_OUTPUT_LIMIT_CHARS, sentPieces);
    let child;
    try {
      /* No shell and no `cmd /c`: the program is started directly, so nothing is
         parsed by a command interpreter. windowsHide keeps a console from flashing. */
      child = (spawnFn || spawn)(bin, SIGNIN_ARGS.slice(), {
        env,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (e) {
      if (catcher) catcher.close();
      return startFailure(e, bin);
    }
    session.child = child;
    current = session;
    if (catcher) {
      catcher.link.then((l) => {
        const full = l ? signinLinkToOpen(l, null) : null;
        if (!full || !finishesByItself(full) || session.killed) return;   // the printed link is opened instead
        session.caught = full;
        openSigninPage(session, null);
      }).catch(() => { /* the same */ });
      child.once('exit', () => catcher.close());
      child.once('error', () => catcher.close());
    }

    let resolveStart;
    const started = new Promise((resolve) => { resolveStart = resolve; });
    child.once('spawn', () => resolveStart(null));
    /* Persistent, not once: an 'error' with no listener throws, and a kill can emit
       one after the start was settled. */
    child.on('error', (e) => resolveStart(e));

    for (const [stream, isStderr] of [[child.stdout, false], [child.stderr, true]]) {
      if (!stream || typeof stream.on !== 'function') continue;
      if (typeof stream.setEncoding === 'function') stream.setEncoding('utf8');
      stream.on('data', (d) => {
        session.screen.push(d);
        if (session.sinceSend) session.sinceSend.push(d);
        if (!isStderr && !session.pageOpened && !session.noOpener) openSigninPageOnce(session);
        // kosmos#9469: the prompt is up and no link was found in what Claude printed: say so, once.
        if (!session.pageOpened && !session.noOpener && !session.noLinkSaid && CODE_PROMPT.test(session.screen.text())) {
          session.noLinkSaid = true;
          const say = () => { if (!session.pageOpened && !session.killed && !session.closed) saySignin('not opened: Claude asked for a code and printed no link Kosmos recognises'); };
          if (!session.catcher) say(); else { const t = setTimeout(say, catchWaitMs); if (t.unref) t.unref(); }   // its opener's link may still come
        }
        if (!isStderr) return;
        session.stderr.push(d);
        if (session.stderrSinceSend) {
          session.stderrSinceSend.push(d);
          if (session.awaitingVerdict && INVALID_CODE_PATTERN.test(session.stderrSinceSend.text())) {
            session.awaitingVerdict = false;
          }
        }
      });
      stream.on('error', () => { /* the exit handling below reports the ending */ });
    }
    if (child.stdin && typeof child.stdin.on === 'function') {
      /* A write racing the exit gets EPIPE; unhandled, that would take the board down. */
      child.stdin.on('error', () => { /* sendCode reports a failed write through its callback */ });
    }
    const markClosed = () => { session.closed = true; };
    child.on('exit', (code, signal) => {
      session.exitCode = code;
      session.signal = signal;
      const t = setTimeout(markClosed, EXIT_PIPE_GRACE_MS);
      if (t && typeof t.unref === 'function') t.unref();
    });
    child.on('close', (code, signal) => {
      if (session.exitCode === null) session.exitCode = code;
      if (session.signal === null) session.signal = signal;
      markClosed();
    });

    const error = await started;
    if (error) {
      if (current === session) current = null;
      return startFailure(error, bin);
    }
    if (current !== session) {
      return { ok: false, stdout: '', stderr: 'the sign-in was stopped before it started' };
    }
    return { ok: true, stdout: '', stderr: '' };
  }

  /**
   * 🛑 AFTER A CODE GOES IN, THE SCREEN SHOWS ONLY WHAT CAME SINCE, until the program
   * refuses the code. A tmux pane redraws: once Claude takes a pasted code the prompt
   * leaves the screen. This kept text never loses anything, so without this the
   * prompt stayed visible through the whole token exchange, and connect.js's rule
   * "the prompt is still up 6 s after a code was typed, so the code was rejected"
   * told the person a VALID code did not work whenever Anthropic took longer than
   * that, and invited a second paste into a program still handling the first.
   * So a send hides everything before it; an `Invalid code` line arriving after the
   * send brings the whole screen back, prompt included, which is exactly the
   * rejection the driver's rule exists to see. While hidden, an empty screen reads as
   * blank and gets the driver's blank grace; an exit still drains and fails as below.
   */
  function visibleScreen(session) {
    return session.awaitingVerdict ? session.sinceSend.text() : session.screen.text();
  }

  async function capture() {
    const session = current;
    if (!session) return { ok: false, stdout: '', stderr: 'the sign-in is not running' };
    /* The keepers already redacted what arrived after each send, before the cap. This
       second pass covers whole pieces in text kept BEFORE the code was sent. */
    const redact = (text) => cleanCaptured(text, session.sentFragments);
    /* The FIRST read after the program ends still returns its final screen, so a
       "Login successful." printed just before exiting is seen (it sets
       connect.js's sawLoginDone). Every later read fails, which is how a closed
       tmux pane looks to the driver, and its #1922 rescue takes it from there. */
    if (!session.closed || !session.drained) {
      if (session.closed) session.drained = true;
      return { ok: true, stdout: redact(visibleScreen(session)), stderr: '' };
    }
    const lines = redact(session.stderr.text()).split('\n').map((l) => l.trimEnd()).filter((l) => l.trim())
      .slice(-STDERR_TAIL_LINES);
    /* Claude's own sentence for the person ("Login failed: ..."). The rest of stderr, and the exit line, are for the
       board's log: connect.js shows `said` and logs `stderr` (#11159). */
    const said = lines.filter((l) => /^\s*Login failed\b/.test(l)).join('\n');
    lines.push(session.exitCode !== null
      ? 'claude auth login exited with code ' + session.exitCode
      : 'claude auth login was stopped' + (session.signal ? ' (' + session.signal + ')' : ''));
    return { ok: false, stdout: '', stderr: lines.join('\n'), said, exitCode: session.exitCode };
  }

  async function sendCode(code) {
    const session = current;
    const stdin = session && session.child && session.child.stdin;
    if (!session || session.closed || !stdin || stdin.destroyed || stdin.writableEnded) {
      return { ok: false, stderr: 'the sign-in is no longer running, so the code had nowhere to go' };
    }
    /* Remembered BEFORE the write, so an echo racing the write is redacted too. */
    for (const fragment of sentFragmentsOf(code)) {
      if (!session.sentFragments.includes(fragment)) session.sentFragments.push(fragment);
    }
    session.sentFragments.sort((a, b) => b.length - a.length);
    const sentPieces = () => session.sentFragments;
    session.sinceSend = createTextKeeper(SIGNIN_OUTPUT_LIMIT_CHARS, sentPieces);
    session.stderrSinceSend = createTextKeeper(SIGNIN_OUTPUT_LIMIT_CHARS, sentPieces);
    session.awaitingVerdict = true;
    /* The error CODE only on failure: the code itself must never ride back out. */
    return new Promise((resolve) => {
      try {
        stdin.write(String(code) + '\n', (err) => resolve(err
          ? { ok: false, stderr: 'the code could not be handed to the sign-in (' + (err.code || 'write failed') + ')' }
          : { ok: true, stderr: '' }));
      } catch (e) {
        resolve({ ok: false, stderr: 'the code could not be handed to the sign-in (' + ((e && e.code) || 'write failed') + ')' });
      }
    });
  }

  /* `auth login` has no screen that waits for Enter, and a bare newline would be read
     as an empty code ("Invalid code"), so there is nothing to send. */
  async function sendEnter() {
    return { ok: true, stderr: '' };
  }

  return { open, capture, sendCode, sendEnter, kill };
}

module.exports = {
  createSigninHost, setSpawn, setBrowserOpener, setPortFinder, setSay, setLinkCatcher, setCatchWaitForTests, signinLineForClaudeFile,
  signinLinkToOpen, parseListeningLoopbackPorts, listeningLoopbackPorts, openInDefaultBrowser, browserOpenCommand, NO_OP_OPENER,
  UNSAFE_ON_COMMAND_LINE,   // also guards the OpenAI device page openaiaccounts opens with openInDefaultBrowser
  SIGNIN_ARGS, SIGNIN_OUTPUT_LIMIT_CHARS, STDERR_TAIL_LINES, SENT_FRAGMENT_MIN_CHARS,
  REDACTION_MARKER,
  normaliseSignInText, redactSecrets, cleanCaptured, sentFragmentsOf, createTextKeeper,
};
