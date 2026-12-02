'use strict';
/**
 * #5953: a stand-in for Meta's Muse Code on Windows, run as a REAL child process so the spawn shape (argv, cwd, env,
 * pipes, the tree kill) is what the real muse.exe gets. It is node itself: a test points the muse binary at
 * process.execPath and adds `--require <this file>` to the child's NODE_OPTIONS, so this file runs first, reads the
 * muse command from argv (node has resolved it as a script path: `exec` or `login`), acts, and exits before node
 * would look for that script. The real lines it prints are the ones measured from Muse Code 1.4.6 on Windows
 * (2026-10-12; see engine/win32muse.js), re-measured on 1.4.25 by Homer (2026-12-01: the signed-out line now also names
 * META_API_KEY). Its `login` half belongs to the sign-in slice of kosmos#5953 (engine/win32musesignin.js, not built yet);
 * until then only the `exec` half is used.
 *
 * FAKE_MUSE_MODE picks what it does (a comma list is taken one per run, counted in FAKE_MUSE_COUNTER).
 * FAKE_MUSE_ENV_OUT, when set, gets the environment Muse reads, as JSON, one line per run.
 * FAKE_MUSE_PIDS, when set, gets "<own pid> <helper pid>" for the `hang` mode's tree.
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const command = path.basename(String(process.argv[1] || ''));
const rest = process.argv.slice(2);
if (command !== 'exec' && command !== 'login') return;   // not a muse run: let node carry on

function mode() {
  const all = String(process.env.FAKE_MUSE_MODE || 'ok').split(',');
  const counter = process.env.FAKE_MUSE_COUNTER;
  if (!counter) return all[0];
  let n = 0;
  try { n = Number(fs.readFileSync(counter, 'utf8')) || 0; } catch { n = 0; }
  fs.writeFileSync(counter, String(n + 1));
  return all[Math.min(n, all.length - 1)];
}
const m = mode();
if (process.env.FAKE_MUSE_ENV_OUT) {
  const pick = {};
  for (const k of ['XDG_CONFIG_HOME', 'TBH_CREDENTIAL_BACKEND', 'MUSE_LOGIN', 'MUSE_NO_AUTO_UPDATE', 'MUSE_NO_MODIFY_PATH', 'KOSMOS_PER_TURN', 'KOSMOS_AGENT_TOKEN', 'CLAUDE_CONFIG_DIR']) pick[k] = process.env[k] === undefined ? null : process.env[k];
  fs.appendFileSync(process.env.FAKE_MUSE_ENV_OUT, JSON.stringify({ command, mode: m, cwd: process.cwd(), args: rest, env: pick }) + '\n');
}
/* Synchronous, so nothing is left for node to do once this file returns: it would look for a script named exec or login.
   fs.writeSync, because process.stdout on a Windows pipe is asynchronous; Atomics.wait, a blocking sleep. */
const out = (t) => fs.writeSync(1, t);
const errOut = (t) => fs.writeSync(2, t);
const sleep = (ms) => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };

function exec() {
  const sid = rest[rest.indexOf('--session-id') + 1];
  const prompt = rest[rest.indexOf('--') + 1];
  const ev = (seq, type, payload) => JSON.stringify({ schema_version: 1, stream: { kind: 'session', id: sid }, sequence: seq, payload_type: type, payload }) + '\n';
  if (m === 'signedout') {
    errOut('missing meta credentials: run `muse login` or set META_API_KEY, or save credentials at ' + path.join(String(process.env.XDG_CONFIG_HOME || ''), 'muse', 'auth.json') + '\n');
    process.exit(1);
  }
  if (m === 'busy') { errOut('session ' + sid + ' is already in use\n'); process.exit(1); }
  if (m === 'hang') {
    out(ev(1, 'run.model.configured', { model_id: 'muse-spark-test' }));
    const helper = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 600000)'], { stdio: 'ignore' });
    if (process.env.FAKE_MUSE_PIDS) fs.writeFileSync(process.env.FAKE_MUSE_PIDS, process.pid + ' ' + helper.pid);
    sleep(600000);
    return;
  }
  out(ev(1, 'runtime.command.accepted', {}));
  out(ev(2, 'run.model.configured', { model_id: 'muse-spark-test' }));
  out(ev(3, 'run.output.delta', { text: 'echo: ' }));
  out(ev(4, 'run.terminal.completed', { terminal: 'completed', text: 'echo: ' + prompt }));
  process.exit(0);
}

function login() {
  const code = 'WXYZ-' + String(1000 + (Number(process.env.FAKE_MUSE_CODE_N) || 0));
  const url = 'https://auth.meta.com/activate?user_code=' + code;
  if (m === 'split') {
    out('Open this page to sign in:\n  https://auth.meta.com/activate?user_co');
    sleep(400);
    out('de=' + code + '\nconfirm this code matches:\n  ' + code + '\n\nWaiting for approval…\n');
    sleep(600000);
    return;
  }
  out('Open this page to sign in:\n  ' + url + '\nconfirm this code matches:\n  ' + code + '\n\nWaiting for approval…\n');
  const wait = Number(process.env.FAKE_MUSE_WAIT_MS) || 300;
  if (m === 'code') { sleep(600000); return; }
  sleep(wait);
  const saved = 'Logged in. Credential saved to ' + path.join(String(process.env.XDG_CONFIG_HOME || ''), 'muse', 'auth.json') + '.\n';
  if (m === 'approve') { out(saved + 'Model API access verified.\n'); process.exit(0); }
  if (m === 'approve-fail') { out(saved); errOut('key mint protocol error: mint response did not parse\n'); process.exit(1); }
  if (m === 'expire') { out('The login request expired before it was approved.\n'); errOut('login failed: the request expired\n'); process.exit(1); }
  if (m === 'deny') { out('The login request was denied.\n'); errOut('login failed: the request was denied\n'); process.exit(1); }
  if (m === 'unsaved') { errOut('login succeeded but saving failed: failed to write credential file at x: keychain write failed (internal error -2147483648)\n'); process.exit(1); }
  if (m === 'zero-silent') process.exit(0);
  process.exit(3);
}

try { if (command === 'exec') exec(); else login(); } catch { process.exit(9); }
process.exit(0);
