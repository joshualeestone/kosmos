'use strict';

/**
 * The kosmos command as THIS machine can actually run it.
 *
 * ⚠️ Bare `kosmos` was a lie on every stock install: the installer links
 * the CLI into ~/.local/bin, which is not on a default macOS PATH, so the
 * taught command failed with "command not found" in every agent's shell --
 * silently, because the engine is never reached and no refusal row can
 * exist (2026-08-18, Josh's machine; the person hit the identical wall in
 * their own terminal minutes earlier).
 *
 * Layouts, probed rather than assumed, most specific first:
 *   installed   this file lives at $KOSMOS_HOME/app/engine; the CLI is
 *               $KOSMOS_HOME/bin/kosmos (stable across updates -- an
 *               update swaps app/, not bin/).
 *   source      this file lives at <repo>/engine; the CLI is
 *               <repo>/install/kosmos.
 * Neither provable: fall back to bare `kosmos` rather than inventing a
 * path we did not verify. `probeRoot` exists for tests.
 */

const fs = require('node:fs');
const path = require('node:path');

function kosmosCli(probeRoot) {
  // On a source checkout this resolves to the repo's PARENT, so the
  // installed probe can only false-positive if that parent coincidentally
  // holds BOTH bin/kosmos and app/server.js -- accepted: the conjunction
  // is the guard, and the source arm below wins on every real checkout
  // only because this arm correctly fails first.
  const installedHome = probeRoot || path.resolve(__dirname, '..', '..');
  if (fs.existsSync(path.join(installedHome, 'bin', 'kosmos'))
   && fs.existsSync(path.join(installedHome, 'app', 'server.js'))) {
    return path.join(installedHome, 'bin', 'kosmos');
  }
  const sourceRoot = probeRoot || path.resolve(__dirname, '..');
  const sourceCli = path.join(sourceRoot, 'install', 'kosmos');
  if (fs.existsSync(sourceCli)) return sourceCli;
  return 'kosmos';
}

/** The taught form: double-quoted only when the path carries whitespace,
    because the agent pastes this line into a shell. A path carrying a
    character that double quotes cannot neutralize (quote, dollar,
    backtick, backslash) falls back to the bare word: a command that may
    not resolve beats teaching a line that expands or executes inside the
    agent's shell. Modeled on the class the installer refuses for
    KOSMOS_HOME, widened for an interactive teaching surface (!, CR, the
    marker strings), and degraded instead of refused because a teaching
    surface has no one to refuse to. */
function kosmosCliShown(probeRoot) {
  const cli = kosmosCli(probeRoot);
  // kosmos#10451: the bare word where the agent's own PATH finds this very file, so a person's permission rule for the
  // bare `kosmos` matches. Never for a test's probeRoot (that layout is not this machine's), and never until a lookup
  // has answered: an unknown keeps the path, since a bare word that resolves to another binary is the worse failure.
  if (probeRoot === undefined && cli !== 'kosmos' && bareIsSame(cli)) return 'kosmos';
  // Newlines are in the class too: a quoted path with a linebreak would
  // put a literal newline (and whatever follows it) inside the managed
  // block, which no other sanitizer ever sees. Marker strings likewise.
  if (/["$`\\\n\r!]/.test(cli) || cli.includes('<!--') || cli.includes('-->')) return 'kosmos';
  // Quote on ANYTHING outside a conservative allowlist, not just
  // whitespace: & ; | < > ( ) * ? [ # ~ are shell-significant bare but
  // neutralized by double quotes -- an unquoted R&D path taught a
  // backgrounded half-command, the exact class the comment above
  // promises never to teach.
  return /[^A-Za-z0-9._/-]/.test(cli) ? '"' + cli + '"' : cli;
}

/* kosmos#10451: does the agent's bare `kosmos` run this same file?
   The agent's shell takes its PATH from the person's login profile (where the installer wires ~/.local/bin, holding a
   link to $KOSMOS_HOME/bin/kosmos), not from this board, which launchd often starts without it. So the question is
   asked of a login shell (`$SHELL -l -c 'command -v kosmos'`), and both answers are compared by their real paths.
   Asked in the background, bounded at LOOKUP_MS, and cached for REFRESH_MS: a teaching line never waits on a shell.
   Until the first answer, and whenever the lookup fails, finds nothing, finds an alias or function, or finds a
   different file, the answer is "not the same" and the full path is taught, as before. Not on Windows: there the
   taught form is already the bare word (see installedKosmosCli below). */
const LOOKUP_MS = 5000;
const REFRESH_MS = 10 * 60 * 1000;
let bareCache = null;      // { cli, same, at }
let bareAsking = false;
let lookupSeam = null;     // tests: (done) => done(err, stdout)

function loginShell() {
  const fromEnv = process.env.SHELL;
  if (fromEnv && path.isAbsolute(fromEnv)) return fromEnv;
  try { const s = require('node:os').userInfo().shell; if (s && path.isAbsolute(s)) return s; } catch { /* none recorded */ }
  return process.platform === 'darwin' ? '/bin/zsh' : '/bin/sh';
}

function lookupBare(done) {
  if (lookupSeam) return lookupSeam(done);
  // A test run never starts the person's login shell: a test that wants an answer gives one through the seam.
  if (process.env.NODE_TEST_CONTEXT || process.env.KOSMOS_TEST_RUN) return done(new Error('test run'), '');
  const { execFile } = require('node:child_process');
  const child = execFile(loginShell(), ['-l', '-c', 'command -v kosmos'],
    { timeout: LOOKUP_MS, killSignal: 'SIGKILL', encoding: 'utf8', maxBuffer: 64 * 1024 },
    (err, stdout) => done(err, stdout));
  try { child.unref(); } catch { /* best effort */ }
}

/* The last absolute path the lookup printed (a profile may print its own lines first), or null: an alias or a
   function prints something else, and counts as not found. */
function lookupAnswer(stdout) {
  const lines = String(stdout || '').split('\n').map((l) => l.trim()).filter(Boolean);
  const last = lines[lines.length - 1];
  return last && path.isAbsolute(last) ? last : null;
}

function samePath(a, b) {
  try { return fs.realpathSync(a) === fs.realpathSync(b); } catch { return false; }
}

function bareIsSame(cli) {
  if (process.platform === 'win32') return false;
  const now = Date.now();
  const fresh = bareCache && bareCache.cli === cli && now - bareCache.at < REFRESH_MS;
  if (!fresh && !bareAsking) {
    bareAsking = true;
    try {
      lookupBare((err, stdout) => {
        bareAsking = false;
        const found = err ? null : lookupAnswer(stdout);
        bareCache = { cli, same: Boolean(found) && samePath(found, cli), at: Date.now() };
      });
    } catch { bareAsking = false; bareCache = { cli, same: false, at: now }; }
  }
  // A cached answer for this same cli is used even while a refresh runs; anything else is "not yet known".
  return Boolean(bareCache && bareCache.cli === cli && bareCache.same);
}

/** Tests only: replace the login-shell lookup, and forget every answer. */
function _bareForTest(seam) { lookupSeam = seam || null; bareCache = null; bareAsking = false; }

/**
 * The INSTALLED kosmos CLI path, or null. Unlike kosmosCli() this NEVER falls
 * back to the source CLI or the bare word: it returns a path only when the
 * installed layout is positively present ($KOSMOS_HOME/bin/kosmos AND
 * $KOSMOS_HOME/app/server.js both exist -- the same conjunction kosmosCli's
 * installed arm uses). #2454: engine/boardrestart gates its `kosmos restart`
 * self-restart on this, so a from-source `node server.js` board (which a stop
 * would never bring back) is NEVER restarted -- it resolves to null here and
 * falls through to the manual-restart banner.
 *
 * 📌 #570: ON A WINDOWS BUNDLE THIS IS NOT null, and nothing there may read it as
 * "a restart is available". The zip now ships `bin\kosmos` (the AGENT's command,
 * tools/windows/kosmos.sh, beside kosmos.ps1 and kosmos-cli.js) next to
 * `app\server.js`, so the installed layout matches -- but that command has no
 * board verbs. `engine/boardrestart.js` never reaches this on win32 (it asks
 * engine/win32board.js whether the board's logon task started this board). And
 * the TAUGHT form stays the bare `kosmos` via `kosmosCliShown`, because the path
 * carries backslashes; the agent's supervisor puts `bin\` on its PATH instead
 * (engine/win32launch.js agentCliDir), see WINDOWS-ROADMAP.md BLOCKER 5.
 */
function installedKosmosCli(probeRoot) {
  const installedHome = probeRoot || path.resolve(__dirname, '..', '..');
  const cli = path.join(installedHome, 'bin', 'kosmos');
  if (fs.existsSync(cli) && fs.existsSync(path.join(installedHome, 'app', 'server.js'))) return cli;
  return null;
}

module.exports = { kosmosCli, kosmosCliShown, installedKosmosCli, lookupAnswer, _bareForTest };
