'use strict';
/* Live verify for click-to-connect, SANDBOXED. Real network, real binary,
   real tmux, real CLI -- and every write root pointed into a temp dir. The
   one thing this never does is complete an OAuth login. */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile, execFileSync } = require('node:child_process');
const { killServerAt } = require(path.join(__dirname, '..', '..', 'test-support', 'tmux-kill.js'));
/* kosmos#9889: the real tmux this check drives. AGENT_WORKFORCE_TMUX_BIN wins; otherwise Homebrew's (a Mac, as before),
   then the system's (/usr/bin/tmux, where apt puts it on a Linux runner). The first that exists is used; a path that
   exists but does not run still fails below as "no runnable tmux". */
const TMUX = process.env.AGENT_WORKFORCE_TMUX_BIN
  || ['/opt/homebrew/bin/tmux', '/usr/local/bin/tmux', '/usr/bin/tmux'].find((p) => fs.existsSync(p))
  || '/opt/homebrew/bin/tmux';

const SB = fs.mkdtempSync(path.join(os.tmpdir(), 'connect-live-'));
console.log('SANDBOX', SB);

const KEEP = process.env.KOSMOS_KEEP_SANDBOX === '1';
/* kosmos#3973: a PRIVATE tmux server. This check starts a real session (connect.start runs
   `tmux new-session`), and a red run exits through fail() without cancelling it. On the shared
   default socket that left a live server with a claude pane for every later check that reads tmux
   (render-talk's status.snapshot() among them). Its own socket directory, short because a Unix
   socket path is capped near 104 bytes, and its server is killed on the way out on every path,
   BEFORE the sandbox below is removed (exit handlers run in the order they are registered): the
   pane runs a claude from the sandbox. */
const TMUX_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-'));
process.env.TMUX_TMPDIR = TMUX_DIR;
delete process.env.TMUX;
// kosmos#9604: the Claude sign-in runs on its own named socket (-L) inside TMUX_DIR, beside `default`.
const SIGNIN_SOCKET = require(path.join(__dirname, '..', '..', 'engine', 'tmuxsignin.js')).homeSocket('kosmos-signin-', 'AGENT_WORKFORCE_CONNECT_SIGNIN_SOCKET');
process.on('exit', () => {
  // KOSMOS_KEEP_SANDBOX=1 keeps the session too, so a red run can still be looked at.
  if (KEEP) { console.log('tmux kept: attach with TMUX_TMPDIR=' + TMUX_DIR + ' tmux -L ' + SIGNIN_SOCKET + ' attach'); return; }
  for (const name of [SIGNIN_SOCKET, 'default']) {
    try {
      /* kosmos#6857: by the socket's path, through the one helper. With TMUX_TMPDIR alone, a folder that is gone by now
         (a /tmp sweep) makes tmux fall back to /tmp/tmux-<uid>/default, the machine's own server, and kill-server ends
         every session on it. The helper never runs tmux for a socket that is not there, and refuses the machine's own. */
      killServerAt(TMUX, path.join(TMUX_DIR, 'tmux-' + process.getuid(), name), { stdio: ['ignore', 'ignore', 'pipe'], timeout: 5000 });
    } catch (e) {
      const why = (String((e && e.stderr) || '').trim() || String((e && e.message) || '')).trim();
      if (e && e.code !== 'ENOENT' && !/no server running|error connecting to .*\(no such file or directory\)/i.test(why)) console.error('WARN could not stop the private tmux server', name, 'in', TMUX_DIR, '-', why.slice(0, 200));
    }
  }
  try { fs.rmSync(TMUX_DIR, { recursive: true, force: true }); } catch { /* nothing to do about it at exit */ }
});

/* The sandbox is REMOVED when this process ends, on every path: pass, fail,
   and a signal. It holds a whole Claude install (359M measured), and
   browser-checks.sh runs this once per cut and once per full suite run, so
   leaving it behind filled the build Mac's disk at 359M a run: 62 of them,
   21GB, and cut 0.5.28 died on the install gate's space check (#872). Set
   KOSMOS_KEEP_SANDBOX=1 to keep it for a look at a red run. */
process.on('exit', () => {
  if (KEEP) { console.log('sandbox kept (KOSMOS_KEEP_SANDBOX=1) at', SB); return; }
  try { fs.rmSync(SB, { recursive: true, force: true }); } catch { /* nothing to do about it at exit */ }
});
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => process.exit(1));

process.env.AGENT_WORKFORCE_DATA = path.join(SB, 'data');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SB, 'config', '.claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = path.join(SB, 'config');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = path.join(SB, 'home', '.local', 'bin', 'claude');
delete process.env.AGENT_WORKFORCE_DRY_RUN;
fs.mkdirSync(path.join(SB, 'config'), { recursive: true });
fs.mkdirSync(path.join(SB, 'home'), { recursive: true });

const connect = require(path.join(__dirname, '..', '..', 'engine', 'connect.js'));
const runners = require(path.join(__dirname, '..', '..', 'engine', 'runners.js'));

const fail = (m) => { console.error('FAIL', m); process.exit(1); };
const pass = (m) => console.log('PASS', m);

(async () => {
  /* ── stage 1: the real download, verified ─────────────────────────────── */
  let lastLog = 0;
  const t0 = Date.now();
  const got = await connect.download((g, total) => {
    if (g - lastLog > 25 * 1024 * 1024) {
      lastLog = g;
      console.log(`  ... ${Math.round(g / 1048576)}MB${total ? ' of ' + Math.round(total / 1048576) + 'MB' : ''}`);
    }
  });
  pass(`downloaded ${got.version} in ${((Date.now() - t0) / 1000).toFixed(1)}s -> ${got.path}`);
  if (!/^\d+\.\d+\.\d+/.test(got.version)) fail('version does not look like a version');
  const st = fs.statSync(got.path);
  if (!(st.mode & 0o100)) fail('binary is not executable');
  pass(`binary is ${Math.round(st.size / 1048576)}MB and executable (checksum verified by the engine before rename)`);

  /* ── stage 2: the real install, into a sandboxed HOME ─────────────────── */
  await new Promise((resolve) => {
    execFile(got.path, ['install'], {
      timeout: 180000,
      env: { ...process.env, HOME: path.join(SB, 'home'), TERM: 'dumb' },
    }, (err, stdout, stderr) => {
      if (err) fail(`claude install failed (no tty): ${err.message}\n${String(stdout).slice(-400)}\n${String(stderr).slice(-400)}`);
      pass('claude install exited 0 with no tty (TERM=dumb), which is how the engine runs it');
      resolve();
    });
  });
  const installed = path.join(SB, 'home', '.local', 'bin', 'claude');
  if (!fs.existsSync(installed)) fail(`launcher not at ${installed} -- the engine expects it there`);
  pass(`launcher landed at HOME/.local/bin/claude, where claudeBinPath() expects it`);

  await new Promise((resolve) => {
    execFile(installed, ['--version'], {
      timeout: 30000, env: { ...process.env, HOME: path.join(SB, 'home') },
    }, (err, stdout) => {
      if (err) fail(`installed claude --version failed: ${err.message}`);
      pass(`installed claude answers: ${String(stdout).trim()}`);
      resolve();
    });
  });

  /* ── stage 3: the real driver, to the paste prompt and no further ─────── */
  const tmux = TMUX;
  /* #1616: runnable, not present. A folder at the tmux path passed this and the
     driver would then fail later inside connect.start() with a worse message
     (the shape the card measured for the engine gates; not measured for this driver). */
  if (!runners.isRunnable(tmux)) fail(`no runnable tmux at ${tmux}`);
  connect.setTickInterval(500);

  await connect.start();
  const deadline = Date.now() + 90000;
  let s;
  for (;;) {
    s = connect.state();
    if (s.phase === 'signin-awaiting-code') break;
    if (s.phase === 'stuck') fail(`driver got stuck: ${s.because}\n${s.tail || ''}`);
    if (Date.now() > deadline) fail(`never reached the paste prompt; parked at ${s.phase}`);
    await new Promise((r) => setTimeout(r, 500));
  }
  pass('the real driver walked the real CLI to signin-awaiting-code');
  if (!s.url || !/oauth/.test(s.url)) fail(`no OAuth URL captured: ${JSON.stringify(s.url)}`);
  pass(`OAuth URL captured (${s.url.slice(0, 60)}...)`);

  await connect.cancel();
  const after = connect.state();
  if (after.phase !== 'idle') fail(`cancel left phase ${after.phase}`);
  pass('cancelled cleanly back to idle; no login was completed');

  /* the config must NOT have gained an account: we never signed in */
  const cfgPath = process.env.AGENT_WORKFORCE_CLAUDE_CONFIG;
  const cfg = fs.existsSync(cfgPath) ? JSON.parse(fs.readFileSync(cfgPath, 'utf8')) : null;
  if (cfg && cfg.oauthAccount) fail('the sandboxed config gained an account -- something completed a login');
  pass('no credentials were created anywhere (sandboxed config has no account block)');

  console.log('\nALL STAGES PASSED.');
  process.exit(0);
})().catch((e) => fail(e.stack || String(e)));
