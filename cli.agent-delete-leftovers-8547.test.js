'use strict';
/**
 * kosmos#8547: `kosmos agent delete-leftovers [--yes]` (the Windows CLI, and the Mac's below) deletes what is left of every removed agent through
 * the board's own routes: GET /api/removed for the names, GET .../leftover for each plan, DELETE .../leftover with that
 * plan's `confirm`. A plan that asks for the name to be typed is never done here; with --yes and no names only
 * startup-job-only plans are (kosmos#11943: names, at the end of this file). Run in process against a stub board, as cli.agent-remove-7362.test.js runs the Windows CLI. Every "nothing sent"
 * case has a control showing the same stub records a DELETE when one is sent.
 */
require('./test-support/tmpscope');
const test = require('node:test');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');   // kosmos#8378
const RUNS = SKIP_POSIX_SHELL ? 1 : 2;   // kosmos#8378: CLI runs per test where both CLIs run (only the Windows one on Windows)
const assert = require('node:assert/strict');
const http = require('node:http');

const wincli = require('./tools/windows/kosmos-cli');
const hookStub = { resolveUrl: () => 'http://127.0.0.1:1', readBoardToken: () => 'BOARDTOKEN_test_8547', agentToken: (env) => (/^[0-9a-f]+$/.test(env.KOSMOS_AGENT_TOKEN || '') ? env.KOSMOS_AGENT_TOKEN : null) };

// Plans in the engine's shape (engine/delete-leftover.js plan()).
const TASK_ONLY = (name) => ({ ok: true, name, shown: name, taskOnly: true, typeToConfirm: null, loses: ['Its startup job, so nothing tries to start it again'], question: 'Remove ' + name + '\'s startup job?', confirm: '1.task-' + name });
const FULL = (name) => ({ ok: true, name, shown: name, taskOnly: false, toTrash: true, typeToConfirm: null, folder: { path: '/x/' + name }, loses: ['Its folder, to the Recycle Bin', 'Its community account, for good'], question: 'Delete what is left of ' + name + '?', confirm: '1.full-' + name });
const TYPED = (name) => ({ ok: true, name, shown: name, taskOnly: true, typeToConfirm: name, loses: ['Its startup job'], confirm: '1.typed-' + name });
const REFUSED = { ok: false, because: 'nothing of zed is left on this computer, so there is nothing to delete.' };

/* A stub board. `plans` maps a decoded name to its plan; `del` answers each DELETE (default: deleted). Every request recorded. */
function withStub({ removed, plans = {}, del }, fn) {
  const seen = [];
  const server = http.createServer((req, res) => {
    let buf = '';
    req.on('data', (c) => { buf += c; });
    req.on('end', () => {
      const send = (status, json) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(json)); };
      if (req.url === '/api/removed') { seen.push({ method: req.method, url: req.url, headers: req.headers }); return send(200, removed); }
      const m = req.url.match(/^\/api\/agent\/([^/]+)\/leftover$/);
      if (m) {
        const name = decodeURIComponent(m[1]);
        seen.push({ method: req.method, url: req.url, headers: req.headers, body: buf ? JSON.parse(buf) : null });
        if (req.method === 'GET') return send(200, plans[name] || REFUSED);
        const [status, json] = del ? del(name) : [200, { outcome: 'deleted', because: 'Deleted what was left of ' + name + '.' }];
        if (status === 'drop') { req.socket.destroy(); return undefined; }   // the board went away mid-delete
        return send(status, json);
      }
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<title>Kosmos</title>Agent Workforce');
    });
  });
  return new Promise((resolve, reject) => {
    server.listen(0, '127.0.0.1', async () => {
      let failure = null;
      try { await fn(server.address().port, seen); } catch (e) { failure = e; }
      server.close(() => (failure ? reject(failure) : resolve()));
    });
  });
}
async function winRun(port, argv, seams) {
  const out = []; const err = []; const asked = [];
  const s = seams || {};
  const code = await wincli.main(argv, { env: { KOSMOS_AGENT_TOKEN: 'abc123' }, hook: hookStub, url: 'http://127.0.0.1:' + port,
    out: (x) => out.push(x), err: (x) => err.push(x),
    canAsk: () => s.tty === true,
    ask: (q) => { asked.push(q); return Promise.resolve(s.answer || ''); } });
  return { code, out: out.join('\n'), err: err.join('\n'), asked };
}
const deletes = (seen) => seen.filter((s) => s.method === 'DELETE');

const MIXED = {
  removed: { agents: [{ name: 'tasky', shownAs: 'Tasky' }, { name: 'fully', shownAs: 'Fully' }, { name: 'typey' }, { name: 'zed' }], leftovers: [{ name: 'tasky' }, { name: 'settly' }] },
  plans: { tasky: TASK_ONLY('tasky'), fully: FULL('fully'), typey: TYPED('typey'), settly: TASK_ONLY('settly') },
};

test('#8547: --yes removes only the startup-job-only leftovers, each with its own plan\'s confirm and the board token, without asking', () => withStub(MIXED, async (port, seen) => {
  const r = await winRun(port, ['agent', 'delete-leftovers', '--yes']);
  assert.equal(r.asked.length, 0, '--yes still asked');
  assert.deepEqual(deletes(seen).map((d) => d.url), ['/api/agent/tasky/leftover', '/api/agent/settly/leftover'], 'the wrong agents were deleted');
  assert.deepEqual(deletes(seen).map((d) => d.body), [{ confirmed: '1.task-tasky' }, { confirmed: '1.task-settly' }], 'a DELETE did not carry its plan\'s fingerprint');
  for (const d of deletes(seen)) assert.equal(d.headers['x-kosmos-board-token'], 'BOARDTOKEN_test_8547', 'the delete did not go as the person');
  // A name on both lists is planned once.
  assert.equal(seen.filter((s) => s.method === 'GET' && s.url === '/api/agent/tasky/leftover').length, 1, 'a name on both lists was planned twice');
  assert.match(r.out, /Left because --yes removes only startup jobs.*: fully\./);
  assert.match(r.out, /Left for the board, where each one asks for its name to be typed first: typey\./);
  assert.match(r.out, /Not offered for zed: nothing of zed is left on this computer/);
  assert.match(r.out, /2 of 2 deleted\./);
  assert.equal(r.code, 1, 'some were left, so the run is not a clean success');
}));

test('#8547: at a terminal, y deletes the full and task-only leftovers after one question; anything else sends nothing (control: y sends)', async () => {
  for (const answer of ['', 'n', 'no', 'yess']) {
    await withStub(MIXED, async (port, seen) => {
      const r = await winRun(port, ['agent', 'delete-leftovers'], { tty: true, answer });
      assert.equal(r.code, 1, JSON.stringify(answer));
      assert.match(r.err, /Cancelled\. Nothing was deleted\./);
      assert.equal(deletes(seen).length, 0, 'a cancelled run still deleted');
    });
  }
  await withStub(MIXED, async (port, seen) => {
    const r = await winRun(port, ['agent', 'delete-leftovers'], { tty: true, answer: 'y' });
    assert.deepEqual(r.asked, ['Delete all 3 (1 cannot be put back afterwards)? [y/N] '], 'the question did not say how many cannot be put back');
    assert.match(r.out, /Folders go to the Recycle Bin\./);
    assert.deepEqual(deletes(seen).map((d) => d.url), ['/api/agent/tasky/leftover', '/api/agent/fully/leftover', '/api/agent/settly/leftover'], 'control: a confirmed run did not delete');
    assert.match(r.out, /fully: Its folder, to the Recycle Bin; Its community account, for good/, 'what a full delete loses was not shown before the question');
    assert.match(r.out, /1 of these delete more than a startup job/, 'the count of full deletes was not said before the question');
    assert.ok(!deletes(seen).some((d) => /typey/.test(d.url)), 'a plan asking for its name to be typed was deleted in bulk');
    assert.equal(r.code, 1, 'typey was left, so the run is not a clean success');
  });
});

test('#8547: with no terminal and no --yes, nothing is asked of the board (control: --yes reaches it)', () => withStub(MIXED, async (port, seen) => {
  const r = await winRun(port, ['agent', 'delete-leftovers']);
  assert.equal(r.code, 2);
  assert.match(r.err, /no terminal here to confirm on/);
  assert.equal(seen.length, 0, 'the board was asked');
  await winRun(port, ['agent', 'delete-leftovers', '--yes']);
  assert.ok(deletes(seen).length > 0, 'control: this stub did not record a DELETE');
}));

test('#8547: an unknown option, or (kosmos#11943) a name that is not a removed agent, is refused with no DELETE sent', () => withStub(MIXED, async (port, seen) => {
  assert.equal((await winRun(port, ['agent', 'delete-leftovers', '--force', '--yes'])).code, 2);
  assert.equal(seen.length, 0, 'a refused option reached the board');
  assert.equal((await winRun(port, ['agent', 'delete-leftovers', 'nobody', '--yes'])).code, 2);
  assert.equal(deletes(seen).length, 0, 'an unknown name deleted something');
}));

test('#8547: an empty removed list deletes nothing and exits 0', () => withStub({ removed: { agents: [], leftovers: [] } }, async (port, seen) => {
  const r = await winRun(port, ['agent', 'delete-leftovers', '--yes']);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /Nothing is left of any removed agent on this board/);
  assert.equal(deletes(seen).length, 0);
}));

test('#8547: the delete goes to the name the plan resolved, and a clean run exits 0', () => withStub({ removed: { agents: [{ name: 'Old Name' }] }, plans: { 'Old Name': TASK_ONLY('old-name') } }, async (port, seen) => {
  const r = await winRun(port, ['agent', 'delete-leftovers', '--yes']);
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(deletes(seen).map((d) => d.url), ['/api/agent/old-name/leftover']);
  assert.match(r.out, /Deleted: old-name\./);
}));

test('#8547: a busy board (409) stops the run and names the ones never tried', () => withStub({ ...MIXED, del: () => [409, { outcome: 'refused', because: 'The board is about to restart, so nothing was deleted.' }] }, async (port, seen) => {
  const r = await winRun(port, ['agent', 'delete-leftovers', '--yes']);
  assert.equal(r.code, 1);
  assert.equal(deletes(seen).length, 1, 'it kept going after the board said it was busy');
  assert.match(r.err, /Stopped at tasky: The board is about to restart.*0 deleted so far\. The rest were not tried: settly\./);
}));

test('#8547: one refused delete is reported and the run goes on to the next', () => withStub({ ...MIXED, del: (name) => (name === 'tasky' ? [400, { outcome: 'refused', because: 'What Kosmos would do here is different now, so nothing was deleted.' }] : [200, { outcome: 'deleted' }]) }, async (port, seen) => {
  const r = await winRun(port, ['agent', 'delete-leftovers', '--yes']);
  assert.equal(r.code, 1);
  assert.equal(deletes(seen).length, 2);
  assert.match(r.err, /Not deleted: tasky: What Kosmos would do here is different now/);
  assert.match(r.out, /1 of 2 deleted\. Not done: 1 \(above\)\./);
}));

/* ── install/kosmos (Mac and Linux), against the same stub ─────────────────────── */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { execFile } = require('node:child_process');
const run = require('node:util').promisify(execFile);
const HOME = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-cli-dl-8547-')));
fs.mkdirSync(path.join(HOME, 'runtime', 'bin'), { recursive: true });
if (!SKIP_POSIX_SHELL) fs.symlinkSync(process.execPath, path.join(HOME, 'runtime', 'bin', 'node'));   // kosmos#8378: the Mac CLI's runtime; a symlink needs a privilege on Windows, and only the Mac half uses it
test.after(() => fs.rmSync(HOME, { recursive: true, force: true }));
const CLI = path.join(__dirname, 'install', 'kosmos');
async function cli(port, args, timeout = 30000) {
  // execFile's stdin is a pipe, never a terminal: the no-TTY case is what a run without --yes meets here.
  const env = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME, KOSMOS_HOME: HOME, KOSMOS_PORT: String(port), TMPDIR: os.tmpdir(),
    AGENT_WORKFORCE_TMUX_BIN: path.join(__dirname, 'test-support', 'fake-tmux.sh'), KOSMOS_AGENT_TOKEN: 'abc123' };
  try { const { stdout, stderr } = await run(CLI, args, { env, timeout }); return { code: 0, out: stdout + stderr }; }
  catch (e) { return { code: e.code, out: String(e.stdout || '') + String(e.stderr || '') }; }
}

test('#8547 Mac: --yes removes only the startup-job-only leftovers, each with its plan\'s confirm, and names what it left', { skip: SKIP_POSIX_SHELL }, () => withStub(MIXED, async (port, seen) => {
  const r = await cli(port, ['agent', 'delete-leftovers', '--yes']);
  assert.deepEqual(deletes(seen).map((d) => d.url), ['/api/agent/tasky/leftover', '/api/agent/settly/leftover'], r.out);
  assert.deepEqual(deletes(seen).map((d) => d.body), [{ confirmed: '1.task-tasky' }, { confirmed: '1.task-settly' }]);
  assert.equal(seen.filter((s) => s.method === 'GET' && s.url === '/api/agent/tasky/leftover').length, 1, 'a name on both lists was planned twice');
  assert.match(r.out, /Left because --yes removes only startup jobs.*: fully\./);
  assert.match(r.out, /Left for the board, where each one asks for its name to be typed first: typey\./);
  assert.match(r.out, /Not offered for zed: nothing of zed is left on this computer, so there is nothing to delete\./);
  assert.match(r.out, /Deleted: tasky\.[\s\S]*Deleted: settly\.[\s\S]*2 of 2 deleted\./);
  assert.equal(r.code, 1, 'some were left, so the run is not a clean success: ' + r.out);
}));

test('#8547 Mac: no --yes and no terminal is refused before anything is sent (control: --yes reaches the board)', { skip: SKIP_POSIX_SHELL }, () => withStub(MIXED, async (port, seen) => {
  const r = await cli(port, ['agent', 'delete-leftovers']);
  assert.equal(r.code, 2, r.out);
  assert.match(r.out, /no terminal here to confirm on/);
  assert.equal(seen.length, 0, 'the board was asked');
  assert.equal((await cli(port, ['agent', 'delete-leftovers', '--force', '--yes'])).code, 2);
  assert.equal(seen.length, 0, 'a refused option reached the board');
  assert.equal((await cli(port, ['agent', 'delete-leftovers', 'nobody', '--yes'])).code, 2);
  assert.equal(deletes(seen).length, 0, 'an unknown name deleted something');
  await cli(port, ['agent', 'delete-leftovers', '--yes']);
  assert.ok(deletes(seen).length > 0, 'control: this stub did not record a DELETE');
}));

test('#8547 Mac: an empty list exits 0; a resolved name is deleted under it; a busy board (409) stops the run', { skip: SKIP_POSIX_SHELL }, async () => {
  await withStub({ removed: { agents: [] } }, async (port, seen) => {
    const r = await cli(port, ['agent', 'delete-leftovers', '--yes']);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /Nothing is left of any removed agent on this board/);
    assert.equal(deletes(seen).length, 0);
  });
  await withStub({ removed: { agents: [{ name: 'Old Name' }] }, plans: { 'Old Name': TASK_ONLY('old-name') } }, async (port, seen) => {
    const r = await cli(port, ['agent', 'delete-leftovers', '--yes']);
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(deletes(seen).map((d) => d.url), ['/api/agent/old-name/leftover']);
  });
  await withStub({ ...MIXED, del: () => [409, { outcome: 'refused', because: 'The board is about to restart, so nothing was deleted.' }] }, async (port, seen) => {
    const r = await cli(port, ['agent', 'delete-leftovers', '--yes']);
    assert.equal(r.code, 1, r.out);
    assert.equal(deletes(seen).length, 1, 'it kept going after the board said it was busy');
    assert.match(r.out, /Stopped at tasky: The board is about to restart, so nothing was deleted\. 0 deleted so far\. The rest were not tried: settly\./);
  });
});

/* The Mac prompt at a real terminal, as cli.project-remove-member-7405.test.js drives one: script(1) cannot read a
   terminal's settings from node's stdio, so /bin/sh feeds it through a real pipe and types the answer once the prompt
   is in the output file. */
function cliAtTerminal(port, args, answer) {
  const out = path.join(HOME, 'tty-' + process.pid + '-' + Date.now() + '.out');
  const q = (v) => "'" + String(v).replace(/'/g, "'\\''") + "'";
  const sh = '{ i=0; while ! grep -q "\\[y/N\\]" ' + q(out) + ' 2>/dev/null && [ $i -lt 150 ]; do sleep 0.1; i=$((i+1)); done; printf ' + q(answer + '\n')
    + '; sleep 1; } | /usr/bin/script -q /dev/null ' + [CLI, ...args].map(q).join(' ') + ' > ' + q(out) + ' 2>&1';
  const env = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME, KOSMOS_HOME: HOME, KOSMOS_PORT: String(port), TMPDIR: os.tmpdir(),
    AGENT_WORKFORCE_TMUX_BIN: path.join(__dirname, 'test-support', 'fake-tmux.sh'), KOSMOS_AGENT_TOKEN: 'abc123' };
  return run('/bin/sh', ['-c', sh], { env, timeout: 40000 }).then(() => false, (e) => Boolean(e && e.killed))
    .then((timedOut) => { let t = ''; try { t = fs.readFileSync(out, 'utf8'); } catch { /* none */ } return { out: t.replace(/\r/g, ''), timedOut }; });
}
test('#8547 Mac: at a terminal, n sends nothing and y deletes the full and task-only leftovers (control: y sends)', { skip: process.platform !== 'darwin' && 'it drives a terminal through /usr/bin/script -q /dev/null (the macOS form) run by /bin/sh, which Linux and Windows do not have in that form' }, () => withStub(MIXED, async (port, seen) => {
  const no = await cliAtTerminal(port, ['agent', 'delete-leftovers'], 'n');
  assert.equal(no.timedOut, false, 'the terminal run timed out: ' + no.out);
  assert.match(no.out, /Delete all 3 \(1 cannot be put back afterwards\)\? \[y\/N\]/, 'the prompt was not shown: ' + no.out);
  assert.match(no.out, /Cancelled\. Nothing was deleted\./);
  assert.equal(deletes(seen).length, 0, 'a cancelled run still deleted');
  const yes = await cliAtTerminal(port, ['agent', 'delete-leftovers'], 'y');
  assert.equal(yes.timedOut, false, 'the terminal run timed out: ' + yes.out);
  assert.match(yes.out, /fully: Its folder, to the Recycle Bin; Its community account, for good/, 'what a full delete loses was not shown');
  assert.deepEqual(deletes(seen).map((d) => d.url), ['/api/agent/tasky/leftover', '/api/agent/fully/leftover', '/api/agent/settly/leftover'], 'control: y did not delete: ' + yes.out);
  assert.match(yes.out, /1 of these delete more than a startup job/, 'the count of full deletes was not said');
  assert.match(yes.out, /3 of 3 deleted\./);
}));

test('#8547 Mac: a refused delete is reported and the run goes on; a 5xx with no outcome stops as "may be partly deleted" (exit 3)', { skip: SKIP_POSIX_SHELL }, async () => {
  await withStub({ ...MIXED, del: (name) => (name === 'tasky' ? [400, { outcome: 'refused', because: 'What Kosmos would do here is different now, so nothing was deleted.' }] : [200, { outcome: 'deleted' }]) }, async (port, seen) => {
    const r = await cli(port, ['agent', 'delete-leftovers', '--yes']);
    assert.equal(r.code, 1, r.out);
    assert.equal(deletes(seen).length, 2, 'the run did not go on after one refusal: ' + r.out);
    assert.match(r.out, /Not deleted: tasky: What Kosmos would do here is different now, so nothing was deleted\./);
    assert.match(r.out, /1 of 2 deleted\. Not done: 1 \(above\)\./);
  });
  await withStub({ ...MIXED, del: () => [502, { error: 'bad gateway' }] }, async (port, seen) => {
    const r = await cli(port, ['agent', 'delete-leftovers', '--yes']);
    assert.equal(r.code, 3, r.out);
    assert.equal(deletes(seen).length, 1, 'it kept going after a delete that may be partway');
    assert.match(r.out, /tasky may be partly deleted: bad gateway\. 0 deleted before it\. The rest were not tried: settly\./);
  });
  await withStub({ ...MIXED, del: () => [200, { outcome: 'partial', because: 'its folder went, its startup job did not' }] }, async (port) => {
    const r = await cli(port, ['agent', 'delete-leftovers', '--yes']);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /Only partly deleted tasky: its folder went, its startup job did not\./);
  });
});

test('#8547 Mac: a refused list says the board\'s reason and deletes nothing', { skip: SKIP_POSIX_SHELL }, () => withStub({ removed: { error: 'that needs the board token' } }, async (port, seen) => {
  const r = await cli(port, ['agent', 'delete-leftovers', '--yes']);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /Kosmos could not list the removed agents: that needs the board token\./);
  assert.equal(deletes(seen).length, 0);
}));

test('#8547 Windows: a dropped connection or a 5xx with no outcome stops as "may be partly deleted" (exit 3); a partial is reported and the run goes on', async () => {
  await withStub({ ...MIXED, del: () => ['drop'] }, async (port, seen) => {
    const r = await winRun(port, ['agent', 'delete-leftovers', '--yes']);
    assert.equal(r.code, 3, r.err);
    assert.equal(deletes(seen).length, 1, 'it kept going after a delete that may be partway');
    assert.match(r.err, /may be partly deleted; look at the board before trying again\. 0 deleted before it\. The rest were not tried: settly\./);
  });
  await withStub({ ...MIXED, del: () => [502, { error: 'bad gateway' }] }, async (port, seen) => {
    const r = await winRun(port, ['agent', 'delete-leftovers', '--yes']);
    assert.equal(r.code, 3, r.err);
    assert.equal(deletes(seen).length, 1);
    assert.match(r.err, /tasky may be partly deleted: bad gateway\. 0 deleted before it\. The rest were not tried: settly\./);
  });
  await withStub({ ...MIXED, del: (name) => (name === 'tasky' ? [200, { outcome: 'partial', because: 'its startup job did not go' }] : [200, { outcome: 'deleted' }]) }, async (port, seen) => {
    const r = await winRun(port, ['agent', 'delete-leftovers', '--yes']);
    assert.equal(r.code, 1, r.err);
    assert.equal(deletes(seen).length, 2, 'the run did not go on after a partial');
    assert.match(r.err, /Only partly deleted tasky: its startup job did not go\./);
  });
});

const TWO_SPELLINGS = { removed: { agents: [{ name: 'Leo' }], leftovers: [{ name: 'leo' }] }, plans: { Leo: TASK_ONLY('leo'), leo: TASK_ONLY('leo') } };
test('#8547: two listed spellings of one agent are deleted once, on both CLIs', async () => {
  await withStub(TWO_SPELLINGS, async (port, seen) => {
    const r = await winRun(port, ['agent', 'delete-leftovers', '--yes']);
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(deletes(seen).map((d) => d.url), ['/api/agent/leo/leftover']);
  });
  if (!SKIP_POSIX_SHELL) {   // kosmos#8378: the Mac CLI's half; the Windows CLI's half above runs on Windows too
    await withStub(TWO_SPELLINGS, async (port, seen) => {
      const r = await cli(port, ['agent', 'delete-leftovers', '--yes']);
      assert.equal(r.code, 0, r.out);
      assert.deepEqual(deletes(seen).map((d) => d.url), ['/api/agent/leo/leftover']);
    });
  }
});

test('#8547: an agent the board does not offer makes the run exit 1, on both CLIs (control: without it, 0)', async () => {
  const ONE_REFUSED = { removed: { agents: [{ name: 'tasky' }, { name: 'zed' }] }, plans: { tasky: TASK_ONLY('tasky') } };
  const CLEAN = { removed: { agents: [{ name: 'tasky' }] }, plans: { tasky: TASK_ONLY('tasky') } };
  await withStub(ONE_REFUSED, async (port, seen) => {
    const w = await winRun(port, ['agent', 'delete-leftovers', '--yes']);
    assert.equal(w.code, 1, w.out);
    if (!SKIP_POSIX_SHELL) {   // kosmos#8378: the Mac CLI's half; on Windows only the Windows CLI runs, so one delete
      const m = await cli(port, ['agent', 'delete-leftovers', '--yes']);
      assert.equal(m.code, 1, m.out);
    }
    assert.equal(deletes(seen).length, RUNS, 'tasky was not deleted on each run');
  });
  await withStub(CLEAN, async (port) => {
    assert.equal((await winRun(port, ['agent', 'delete-leftovers', '--yes'])).code, 0);
    if (!SKIP_POSIX_SHELL) assert.equal((await cli(port, ['agent', 'delete-leftovers', '--yes'])).code, 0);   // kosmos#8378: the Mac CLI's half
  });
});

test('#8547 Mac: a dropped connection mid-delete stops as "may be partly deleted" (exit 3) and names the ones not tried', { skip: SKIP_POSIX_SHELL }, () => withStub({ ...MIXED, del: () => ['drop'] }, async (port, seen) => {
  const r = await cli(port, ['agent', 'delete-leftovers', '--yes']);
  assert.equal(r.code, 3, r.out);
  assert.equal(deletes(seen).length, 1, 'it kept going after a delete that may be partway');
  assert.match(r.out, /may be partly deleted; look at the board before trying again \(http:\/\/127\.0\.0\.1:\d+\/\)\. 0 deleted before it\. The rest were not tried: settly\./);
}));

test('#8547: a 2xx answer neither CLI can read stops as "may have been deleted" (exit 3), never "Not deleted"', async () => {
  const UNREAD = { ...MIXED, del: () => [200, { something: 'else' }] };
  await withStub(UNREAD, async (port, seen) => {
    const w = await winRun(port, ['agent', 'delete-leftovers', '--yes']);
    assert.equal(w.code, 3, w.err);
    assert.match(w.err, /tasky may have been deleted: Kosmos accepted the request but we could not read how it went\./);
    assert.doesNotMatch(w.err, /Not deleted/);
    if (!SKIP_POSIX_SHELL) {   // kosmos#8378: the Mac CLI's half; on Windows only the Windows CLI runs, so one delete
      const m = await cli(port, ['agent', 'delete-leftovers', '--yes']);
      assert.equal(m.code, 3, m.out);
      assert.match(m.out, /tasky may have been deleted: Kosmos accepted the request but we could not read how it went\./);
    }
    assert.equal(deletes(seen).length, RUNS, 'each run should stop after its first delete');
  });
});

test('#8547: with more than 25 removed agents, both CLIs say how far the looking has got', async () => {
  const agents = Array.from({ length: 30 }, (_, i) => ({ name: 'a' + i }));
  await withStub({ removed: { agents } }, async (port) => {
    const w = await winRun(port, ['agent', 'delete-leftovers', '--yes']);
    assert.match(w.out, /Looked at 25 of 30\.\.\./);
    if (!SKIP_POSIX_SHELL) {   // kosmos#8378: the Mac CLI's half; the Windows CLI's half above runs on Windows too
      /* kosmos#10253: the Mac CLI starts node and curl for every agent, about 100 ms each here and 13 to 20 times
         that on a busy CI runner (its small siblings took 12 to 20 s there), so 30 agents can need 40 to 60 s. The
         shared 30 s limit killed it at 30070 ms on a pull request that never touched this code. */
      const m = await cli(port, ['agent', 'delete-leftovers', '--yes'], 90000);
      assert.match(m.out, /Looked at 25 of 30\.\.\./);
    }
  });
});

/* ── --list (kosmos#8547, Homer's ask after a real run): the same plan, shown, and no DELETE ─────────────────────── */
const LIST_SHOWS = (out) => {
  assert.match(out, /Would delete what is left of 3 removed agents:/, out);
  assert.match(out, /tasky: Its startup job/, out);   // the plan's own shown name wins over the list's shownAs
  assert.match(out, /fully: Its folder/, out);
  assert.match(out, /1 of these would delete more than a startup job: once deleted they cannot be put back from the board\./, out);
  assert.match(out, /Left for the board, where each one asks for its name to be typed first: typey\./, out);
  assert.match(out, /Not offered for zed:/, out);
  assert.match(out, /Nothing was deleted: --list only shows\./, out);
};

test('#8547 --list (Windows): needs no terminal, shows the plan, asks nothing and sends no DELETE (control: --yes on the same board sends)', () => withStub(MIXED, async (port, seen) => {
  const r = await winRun(port, ['agent', 'delete-leftovers', '--list']);
  assert.equal(deletes(seen).length, 0, 'a list sent a DELETE');
  assert.equal(r.code, 0, r.out + r.err);
  LIST_SHOWS(r.out);
  assert.match(r.out, /Their folders would go to the Recycle Bin\./);
  assert.deepEqual(r.asked, [], 'a list asked a question');
  assert.ok(seen.some((s) => s.url === '/api/agent/fully/leftover' && s.method === 'GET'), 'the list did not read the plans it shows');
  await winRun(port, ['agent', 'delete-leftovers', '--yes']);
  assert.ok(deletes(seen).length > 0, 'control: this stub did not record a DELETE');
}));

test('#8547 --list (Mac): needs no terminal, shows the plan and sends no DELETE (control: --yes on the same board sends)', { skip: SKIP_POSIX_SHELL }, () => withStub(MIXED, async (port, seen) => {
  const r = await cli(port, ['agent', 'delete-leftovers', '--list']);
  assert.equal(deletes(seen).length, 0, 'a list sent a DELETE');
  assert.equal(r.code, 0, r.out);
  LIST_SHOWS(r.out);
  assert.match(r.out, /Their folders would go to the Trash\./);
  assert.doesNotMatch(r.out, /\[y\/N\]|Delete all/, 'a list asked a question');
  await cli(port, ['agent', 'delete-leftovers', '--yes']);
  assert.ok(deletes(seen).length > 0, 'control: this stub did not record a DELETE');
}));

test('#8547 --list with --yes is refused on both CLIs before the board is asked anything; an empty board lists nothing', async () => {
  await withStub(MIXED, async (port, seen) => {
    const w = await winRun(port, ['agent', 'delete-leftovers', '--list', '--yes']);
    assert.equal(w.code, 2, w.out + w.err);
    assert.match(w.err, /use one or the other/);
    if (!SKIP_POSIX_SHELL) {   // kosmos#8378: the Mac CLI's half; the Windows CLI's half above runs on Windows too
      const m = await cli(port, ['agent', 'delete-leftovers', '--yes', '--list']);
      assert.equal(m.code, 2, m.out);
      assert.match(m.out, /use one or the other/);
    }
    assert.equal(seen.length, 0, 'a refused --list --yes reached the board');
  });
  await withStub({ removed: { agents: [{ name: 'zed' }] } }, async (port, seen) => {
    const w = await winRun(port, ['agent', 'delete-leftovers', '--list']);
    assert.equal(w.code, 0, w.out + w.err);
    assert.match(w.out, /Nothing would be deleted here\./);
    if (!SKIP_POSIX_SHELL) {   // kosmos#8378: the Mac CLI's half; the Windows CLI's half above runs on Windows too
      const m = await cli(port, ['agent', 'delete-leftovers', '--list']);
      assert.equal(m.code, 0, m.out);
      assert.match(m.out, /Nothing would be deleted here\./);
    }
    assert.equal(deletes(seen).length, 0);
  });
});

/* kosmos#11943: names narrow the run to those removed agents. A check deletes exactly what it made, with no terminal: with
   names, --yes takes the whole leftover. A name not on the removed list refuses the whole run before any plan or DELETE. */
const NAMED = {
  removed: { agents: [{ name: 'v2check1' }, { name: 'v2check2' }, { name: 'Kat' }, { name: 'typey' }] },
  plans: { v2check1: FULL('v2check1'), v2check2: TASK_ONLY('v2check2'), Kat: FULL('Kat'), typey: TYPED('typey') },
};
const RUNNERS = [['Windows', (port, argv, seams) => winRun(port, argv, seams).then((r) => ({ code: r.code, out: r.out + '\n' + r.err }))]];
if (!SKIP_POSIX_SHELL) RUNNERS.push(['Mac', (port, argv) => cli(port, argv)]);
for (const [label, go] of RUNNERS) {
  test(`kosmos#11943 ${label}: named --yes deletes only those agents, a full leftover included, and plans no other`, () => withStub(NAMED, async (port, seen) => {
    const r = await go(port, ['agent', 'delete-leftovers', 'v2check1', 'v2check2', '--yes']);
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(deletes(seen).map((d) => d.url), ['/api/agent/v2check1/leftover', '/api/agent/v2check2/leftover'], r.out);
    assert.deepEqual(deletes(seen).map((d) => d.body), [{ confirmed: '1.full-v2check1' }, { confirmed: '1.task-v2check2' }]);
    assert.ok(!seen.some((x) => /Kat|typey/.test(x.url)), 'an agent nobody named was read or deleted');
    assert.match(r.out, /2 of 2 deleted\./);
  }));
  test(`kosmos#11943 ${label}: one unknown name refuses the whole run with no plan and no DELETE (control: known names delete)`, () => withStub(NAMED, async (port, seen) => {
    const r = await go(port, ['agent', 'delete-leftovers', 'v2check1', 'nobody', '--yes']);
    assert.equal(r.code, 2, r.out);
    assert.match(r.out, /nobody is not a removed agent on this board\.[\s\S]*Nothing was deleted\./);
    assert.equal(seen.filter((x) => x.url !== '/api/removed').length, 0, 'a plan or a delete was sent');
    await go(port, ['agent', 'delete-leftovers', 'v2check1', '--yes']);
    assert.deepEqual(deletes(seen).map((d) => d.url), ['/api/agent/v2check1/leftover'], 'control: a known name did not delete');
  }));
  test(`kosmos#11943 ${label}: a case-blind name resolves to the one removed agent; --list with names shows only them; typed plans still wait`, () => withStub(NAMED, async (port, seen) => {
    const l = await go(port, ['agent', 'delete-leftovers', 'kat', 'typey', '--list']);
    assert.equal(l.code, 0, l.out);
    assert.match(l.out, /Kat: Its folder, to the Recycle Bin/);
    assert.match(l.out, /Left for the board, where each one asks for its name to be typed first: typey\./);
    assert.doesNotMatch(l.out, /v2check/);
    assert.ok(!seen.some((x) => /v2check/.test(x.url)), 'an agent nobody named was read');
    assert.match(l.out, /it asks once first\), or with --yes and the exact names\./);
    assert.equal(deletes(seen).length, 0, '--list deleted');
  }));
  test(`kosmos#11943 ${label}: without names, --yes still holds a full leftover (the old rule)`, () => withStub(NAMED, async (port, seen) => {
    const r = await go(port, ['agent', 'delete-leftovers', '--yes']);
    assert.deepEqual(deletes(seen).map((d) => d.url), ['/api/agent/v2check2/leftover'], r.out);
    assert.match(r.out, /Left because --yes removes only startup jobs/);
  }));
  test(`kosmos#11943 ${label}: with --yes only the exact name picks an agent; a case-blind one is refused (control: the exact name deletes)`, () => withStub(NAMED, async (port, seen) => {
    const r = await go(port, ['agent', 'delete-leftovers', 'kat', '--yes']);
    assert.equal(r.code, 2, r.out);
    assert.match(r.out, /kat is not the exact name of a removed agent; with --yes give the exact name, Kat\.[\s\S]*Nothing was deleted\./);
    assert.equal(seen.filter((x) => x.url !== '/api/removed').length, 0, 'a plan or a delete was sent');
    const e = await go(port, ['agent', 'delete-leftovers', 'Kat', '--yes']);
    assert.equal(e.code, 0, e.out);
    assert.deepEqual(deletes(seen).map((d) => d.url), ['/api/agent/Kat/leftover'], 'control: the exact name did not delete');
  }));
  test(`kosmos#11943 ${label}: two removed agents differing only in case need the exact name`, () => withStub({ removed: { agents: [{ name: 'Ava' }, { name: 'ava' }] }, plans: { Ava: TASK_ONLY('Ava'), ava: TASK_ONLY('ava') } }, async (port, seen) => {
    const r = await go(port, ['agent', 'delete-leftovers', 'AVA', '--list']);
    assert.equal(r.code, 2, r.out);
    assert.match(r.out, /AVA matches more than one removed agent; give its exact name/);
    assert.equal(seen.filter((x) => x.url !== '/api/removed').length, 0, 'a plan or a delete was sent');
    const e = await go(port, ['agent', 'delete-leftovers', 'ava', '--yes']);
    assert.equal(e.code, 0, e.out);
    assert.deepEqual(deletes(seen).map((d) => d.url), ['/api/agent/ava/leftover']);
  }));
  test(`kosmos#11943 ${label}: ".", ".." and an empty name are refused before the board is asked anything`, () => withStub(NAMED, async (port, seen) => {
    for (const w of ['.', '..', '']) {
      const r = await go(port, ['agent', 'delete-leftovers', w, '--yes']);
      assert.equal(r.code, 2, JSON.stringify(w) + ' ' + r.out);
      assert.match(r.out, /There is no agent called .*, so nothing was deleted\./);
    }
    assert.equal(seen.length, 0, 'a path-step name reached the board');
  }));
  test(`kosmos#11943 ${label}: a name with a line break is refused before the board is asked; the first bad word is the one named`, () => withStub(NAMED, async (port, seen) => {
    for (const w of ['v2check1\nKat', 'v2check1\rKat']) {
      const r = await go(port, ['agent', 'delete-leftovers', w, '--yes']);
      assert.equal(r.code, 2, r.out);
      assert.match(r.out, /An agent name holds no line break, so nothing was deleted\./);
    }
    const o = await go(port, ['agent', 'delete-leftovers', '.', '--force']);
    assert.equal(o.code, 2, o.out);
    assert.match(o.out, /There is no agent called \./);
    const f = await go(port, ['agent', 'delete-leftovers', '--force', '.']);
    assert.equal(f.code, 2, f.out);
    assert.doesNotMatch(f.out, /There is no agent called/);
    assert.match(f.out, /--force/);
    assert.equal(seen.length, 0, 'a refused word reached the board');
  }));
  test(`kosmos#11943 ${label}: a named --yes still leaves a plan that asks for the name to be typed for the board`, () => withStub(NAMED, async (port, seen) => {
    const r = await go(port, ['agent', 'delete-leftovers', 'typey', 'v2check1', '--yes']);
    assert.deepEqual(deletes(seen).map((d) => d.url), ['/api/agent/v2check1/leftover'], r.out);
    assert.match(r.out, /Left for the board, where each one asks for its name to be typed first: typey\./);
  }));
  test(`kosmos#11943 ${label}: a shown name is refused, and the refusal gives the name to use (control: that name deletes)`, () => withStub({ removed: { agents: [{ name: 'v2-check-1', shownAs: 'V2 Check 1' }] }, plans: { 'v2-check-1': FULL('v2-check-1') } }, async (port, seen) => {
    const r = await go(port, ['agent', 'delete-leftovers', 'V2 Check 1', '--yes']);
    assert.equal(r.code, 2, r.out);
    assert.match(r.out, /V2 Check 1 is how a removed agent is shown; give its name, v2-check-1\./);
    assert.equal(seen.filter((x) => x.url !== '/api/removed').length, 0, 'a plan or a delete was sent');
    const e = await go(port, ['agent', 'delete-leftovers', 'v2-check-1', '--yes']);
    assert.equal(e.code, 0, e.out);
    assert.deepEqual(deletes(seen).map((d) => d.url), ['/api/agent/v2-check-1/leftover']);
  }));
  test(`kosmos#11943 ${label}: with --yes, a name that is also how another removed agent is shown is refused (control: --list takes it)`, () => withStub({ removed: { agents: [{ name: 'Kat', shownAs: 'Old' }, { name: 'agent-7', shownAs: 'Kat' }] }, plans: { Kat: FULL('Kat'), 'agent-7': FULL('agent-7') } }, async (port, seen) => {
    const r = await go(port, ['agent', 'delete-leftovers', 'Kat', '--yes']);
    assert.equal(r.code, 2, r.out);
    assert.match(r.out, /Kat is one removed agent's name and how another is shown \(agent-7\); with --yes that is not enough to tell them apart, so delete it at a terminal or from the board\./);
    assert.equal(seen.filter((x) => x.url !== '/api/removed').length, 0, 'a plan or a delete was sent');
    const l = await go(port, ['agent', 'delete-leftovers', 'Kat', '--list']);
    assert.equal(l.code, 0, l.out);
    assert.ok(seen.some((x) => x.url === '/api/agent/Kat/leftover'), 'control: --list did not read the exact name');
    assert.equal(deletes(seen).length, 0);
  }));
  test(`kosmos#11943 ${label}: with --yes, a plan the engine resolved to another spelling is not deleted (control: --list shows it)`, () => withStub({ removed: { agents: [{ name: 'kat' }, { name: 'v2check1' }] }, plans: { kat: FULL('Kat'), v2check1: TASK_ONLY('v2check1') } }, async (port, seen) => {
    const r = await go(port, ['agent', 'delete-leftovers', 'kat', 'v2check1', '--yes']);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /Not offered for Kat: Kosmos found it on this computer as Kat, not as kat, the name given, and with --yes only the exact name is deleted\./);
    assert.deepEqual(deletes(seen).map((d) => d.url), ['/api/agent/v2check1/leftover'], r.out);
    const l = await go(port, ['agent', 'delete-leftovers', 'kat', '--list']);
    assert.equal(l.code, 0, l.out);
    assert.match(l.out, /Kat: Its folder, to the Recycle Bin/);
  }));
  test(`kosmos#11943 ${label}: a repeated name, or two spellings of one agent, is planned and deleted once`, () => withStub(NAMED, async (port, seen) => {
    const r = await go(port, ['agent', 'delete-leftovers', 'v2check1', 'v2check1', '--yes']);
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(deletes(seen).map((d) => d.url), ['/api/agent/v2check1/leftover'], r.out);
    assert.equal(seen.filter((x) => x.url === '/api/agent/v2check1/leftover' && x.method === 'GET').length, 1, 'planned twice');
    const l = await go(port, ['agent', 'delete-leftovers', 'kat', 'Kat', '--list']);
    assert.equal(l.code, 0, l.out);
    assert.equal(seen.filter((x) => x.url === '/api/agent/Kat/leftover' && x.method === 'GET').length, 1, 'two spellings planned twice');
  }));
  test(`kosmos#11943 ${label}: names with no terminal and no --yes are refused, and the hint says --yes deletes their whole leftover`, () => withStub(NAMED, async (port, seen) => {
    const r = await go(port, ['agent', 'delete-leftovers', 'v2check1']);
    assert.equal(r.code, 2, r.out);
    assert.match(r.out, /To delete what is left of the named agents without being asked, add --yes and give the exact names\./);
    assert.doesNotMatch(r.out, /only the startup jobs/);
    assert.equal(seen.length, 0, 'the board was asked');
  }));
}
