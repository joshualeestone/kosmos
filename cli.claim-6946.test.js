'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #6946: `kosmos claim <project> <postId> [--release | --status]` posts to /api/react with `claim` set, as THIS agent, and says in
 * words whether the post is now yours, already yours, given back, or held by somebody else (exit 1, naming them). The
 * claim rule itself is pinned in engine/roomclaim-6946.test.js; this is the CLI half meeting it. Harness copied from
 * cli.react-2255.test.js.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { eventually } = require('./test-support/eventually');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { execFile } = require('node:child_process');
/* #4796: the CLI reads the board token from the data root. A fresh one here, so the live board's token never
   travels to this test's stub board (or into anything the test records). */
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-cli-claim-6946-'));
process.on('exit', () => { try { fs.rmSync(DATA, { recursive: true, force: true }); } catch { /* best effort */ } });

const CLI = path.join(__dirname, 'install', 'kosmos');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');   // kosmos#8378
const TOKEN = 'boardtok-6946';
const THUMB = '\u{1F44D}';

function makeHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-6946-home-'));
  const root = path.join(home, 'root');
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(path.join(home, 'runtime', 'bin'), { recursive: true });
  fs.mkdirSync(path.join(home, 'app', 'engine'), { recursive: true });
  fs.symlinkSync(process.execPath, path.join(home, 'runtime', 'bin', 'node'));
  fs.writeFileSync(path.join(home, 'app', 'engine', 'store.js'),
    `module.exports = { ROOT: ${JSON.stringify(root)} };\n`);
  return { home, root };
}

// A stub that records each /api/react POST (parsed body + board-token header) and
// answers with whatever the current test wants, so the CLI's message arm can be
// judged. Non-API routes serve the health page so healthy() passes. Rejects on a
// thrown assertion rather than swallowing it (the cli.presents-token lesson).
function withStub(reply, fn) {
  const seen = [];
  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url.startsWith('/api/react')) {
      let buf = '';
      req.on('data', (c) => (buf += c));
      req.on('end', () => {
        let body = null;
        try { body = JSON.parse(buf || '{}'); } catch { body = { _unparsed: buf }; }
        seen.push({ body, token: req.headers['x-kosmos-board-token'] });
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(reply()));
      });
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<title>Kosmos</title>Agent Workforce');
  });
  return new Promise((resolve, reject) => {
    server.listen(0, '127.0.0.1', async () => {
      let failure = null;
      try { await fn(server.address().port, seen); } catch (e) { failure = e; }
      server.close(() => (failure ? reject(failure) : resolve()));
    });
  });
}

function runCli(args, env) {
  return new Promise((resolve, reject) => {
    execFile(CLI, args, { env, timeout: 15000 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code (' + (err.signal || err.code) + '): killed by the harness timeout, over the output buffer, or never started. ' + (stderr || ''))); return; }
      resolve({ code: err ? err.code : 0, stdout: stdout || '', stderr: stderr || '' });
    });
  });
}

async function claim(port, seen, args, extraEnv) {
  const before = seen.length;
  const env = { ...process.env, AGENT_WORKFORCE_DATA: DATA, KOSMOS_PORT: String(port), TMUX_PANE: '%42', ...extraEnv };
  const out = await runCli(['claim', ...args], env);
  // #5727: load-aware poll, was a count-based for-tick loop (positive wait); .catch keeps the old no-throw behaviour so the caller's assertion stays the failure check.
  // kosmos#9574: the stub records a request BEFORE it answers, and the CLI waits for that answer before it exits, so by
  // now anything sent is already in `seen` and a positive wait returns at once. Only the cases that RECORD nothing waited
  // here, the full 5 s each (two usage errors, and the hang-up test, whose throwaway `seen` cannot change). A short margin
  // is kept for a send the CLI might ever make without waiting for its answer.
  await eventually(() => seen.length !== before, (v) => v, { timeoutMs: 300, stepMs: 50 }).catch(() => {});
  return out;
}


test('#6946: kosmos claim sends claim, never an emoji, with its own pane and the board token', { skip: SKIP_POSIX_SHELL }, () =>
  withStub(() => ({ ok: true, op: 'add', emoji: '\u{1F64B}', of: 'm3' }), async (port, seen) => {
    const { home, root } = makeHome();
    try {
      fs.writeFileSync(path.join(root, 'board.token'), TOKEN);
      const out = await claim(port, seen, ['payroll-app', 'm3'], { KOSMOS_HOME: home });
      assert.equal(seen.length, 1, 'the claim did not reach /api/react');
      assert.deepEqual(seen[0].body, { project: 'payroll-app', of: 'm3', claim: 'claim', from_pane: '%42' });
      assert.equal(seen[0].token, TOKEN);
      assert.match(out.stdout, /Claimed: that post is yours, and the room shows it\./);
      assert.equal(out.code, 0);
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  }));

test('#6946: --release sends release, in either position', { skip: SKIP_POSIX_SHELL }, () =>
  withStub(() => ({ ok: true, op: 'remove', emoji: '\u{1F64B}', of: 'm3' }), async (port, seen) => {
    for (const args of [['p', 'm3', '--release'], ['--release', 'p', 'm3']]) {
      const out = await claim(port, seen, args);
      assert.equal(seen[seen.length - 1].body.claim, 'release', 'args ' + args.join(' '));
      assert.match(out.stdout, /Gave that post back/);
      assert.equal(out.code, 0);
    }
  }));

test('#6946: a claim already yours says so and exits 0', { skip: SKIP_POSIX_SHELL }, () =>
  withStub(() => ({ ok: true, op: 'already', emoji: '\u{1F64B}', of: 'm3' }), async (port, seen) => {
    const out = await claim(port, seen, ['p', 'm3']);
    assert.match(out.stdout, /That post is already yours\./);
    assert.equal(out.code, 0);
  }));

test('#6946: a post somebody else holds is refused with their name and exit 4 (kosmos#10421)', { skip: SKIP_POSIX_SHELL }, async () => {
  const because = 'ann claimed that post 3 minutes ago, so do not post that you are taking it: read the room, and ask ann if you can help';
  await withStub(() => ({ ok: false, claimedBy: 'ann', claimedAt: '2026-10-22T23:00:00.000Z', because }), async (port, seen) => {
    const out = await claim(port, seen, ['p', 'm3']);
    assert.equal(out.code, 4, 'a post someone else holds must exit 4, not 0 or 1');
    assert.ok((out.stdout + out.stderr).includes('Not claimed: ' + because), out.stdout + out.stderr);
  });
});

test('kosmos#10421: a post that asks someone else first exits 4; a claim refused for any other reason still exits 1', { skip: SKIP_POSIX_SHELL }, async () => {
  await withStub(() => ({ ok: false, askedOf: ['ann'], because: 'that post asks ann, so it is theirs to take for 5 more minutes' }), async (port, seen) => {
    const out = await claim(port, seen, ['p', 'm3']);
    assert.equal(out.code, 4, out.stdout + out.stderr);
  });
  await withStub(() => ({ ok: false, because: 'you are not on that project, so this room is not yours to react in' }), async (port, seen) => {
    const out = await claim(port, seen, ['p', 'm3']);
    assert.equal(out.code, 1, 'CONTROL: a real refusal is not "taken"');
  });
  await withStub(() => ({ ok: false, claimedBy: 'ann', because: 'there is no post by that id in this room' }), async (port, seen) => {
    const out = await claim(port, seen, ['p', 'm3', '--status']);
    assert.equal(out.code, 1, 'a --status that could not check is a failure, whatever the body names');
  });
  await withStub(() => ({ ok: false, claimedBy: 'ann', because: 'you are not on that project, so this room is not yours to react in' }), async (port, seen) => {
    const out = await claim(port, seen, ['p', 'm3', '--release']);
    assert.equal(out.code, 1, 'a refused release is a failure, whatever the body names');
  });
});

test('#6946: no post id prints the usage, exits 2, and sends nothing', { skip: SKIP_POSIX_SHELL }, () =>
  withStub(() => ({ ok: true, op: 'add' }), async (port, seen) => {
    const out = await claim(port, seen, ['p']);
    assert.equal(out.code, 2);
    assert.match(out.stdout + out.stderr, /Usage: kosmos claim <project-id> <post-id> \[--release \| --status \| --say\]/);
    assert.equal(seen.length, 0);
  }));

test('#6946: a release with nothing held exits 0, and a refused release says it was not given back', { skip: SKIP_POSIX_SHELL }, async () => {
  await withStub(() => ({ ok: true, op: 'none', emoji: '\u{1F64B}', of: 'm3' }), async (port, seen) => {
    const out = await claim(port, seen, ['p', 'm3', '--release']);
    assert.equal(out.code, 0, 'a retried release that already landed must not read as a failure');
    assert.match(out.stdout, /That post is not claimed by you, so there was nothing to give back\.\n/);
  });
  await withStub(() => ({ ok: true, op: 'none', emoji: '\u{1F64B}', of: 'm3', claimedBy: 'ann' }), async (port, seen) => {
    const out = await claim(port, seen, ['p', 'm3', '--release']);
    assert.equal(out.code, 0);
    assert.match(out.stdout, /nothing to give back\. ann holds it\./, 'a release with nothing held did not say who holds the post');
  });
  const because = 'you are not on that project, so this room is not yours to react in';
  await withStub(() => ({ ok: false, claimedBy: 'ann', because }), async (port, seen) => {
    const out = await claim(port, seen, ['p', 'm3', '--release']);
    assert.equal(out.code, 1);
    assert.ok((out.stdout + out.stderr).includes('Not given back: ' + because), out.stdout + out.stderr);
  });
});

test('#6952: kosmos react with a raised hand says it made a claim; control: another emoji says reacted', { skip: SKIP_POSIX_SHELL }, async () => {
  const env = (port) => ({ ...process.env, AGENT_WORKFORCE_DATA: DATA, KOSMOS_PORT: String(port), TMUX_PANE: '%42' });
  await withStub(() => ({ ok: true, op: 'add', emoji: '\u{1F64B}', of: 'm530' }), async (port) => {
    const out = await runCli(['react', 'proj-1', '530', '\u{1F64B}'], env(port));
    assert.equal(out.code, 0);
    assert.ok(out.stdout.includes('Claimed: a raised hand is a claim, so that post is yours and the room shows it. Say in the room what you are doing with it; kosmos claim proj-1 m530 --release gives it back.'), 'the claim sentence drifted, or names the post as typed: ' + out.stdout);
  });
  await withStub(() => ({ ok: true, op: 'remove', emoji: '\u{1F64B}', of: 'm530', released: true }), async (port) => {
    const out = await runCli(['react', 'proj-1', 'm530', '\u{1F64B}'], env(port));
    assert.match(out.stdout, /Gave that post back: your raised hand is off it, so it is no longer claimed by you\./);
  });
  await withStub(() => ({ ok: true, op: 'remove', emoji: '\u{1F64B}', of: 'm530' }), async (port) => {
    const out = await runCli(['react', 'proj-1', 'm530', '\u{1F64B}'], env(port));
    assert.match(out.stdout, /Took your .* back off that post\./, 'an old pill that was never the claim was reported as a give-back');
  });
  await withStub(() => ({ ok: true, op: 'add', emoji: '\u{1F525}', of: 'm3' }), async (port) => {
    const out = await runCli(['react', 'p', 'm3', '\u{1F525}'], env(port));
    assert.match(out.stdout, /Reacted \u{1F525} to that post\./u);
  });
});

/* kosmos#8721: --status sends status and prints who holds it, changing nothing; with --release it is a usage error. */
test('kosmos#8721: --status sends status and says who holds the post, whether yours, or nobody', { skip: SKIP_POSIX_SHELL }, async () => {
  const answers = [
    [{ ok: true, op: 'status', of: 'm3', mine: false, claimedBy: 'ann', claimedAge: '3 minutes ago' }, 'ann holds that post (claimed 3 minutes ago). Nothing was claimed.'],
    [{ ok: true, op: 'status', of: 'm3', mine: true, claimedBy: 'bob', claimedAge: 'just now' }, 'That post is yours (claimed just now). Nothing was changed.'],
    [{ ok: true, op: 'status', of: 'm3', mine: false }, 'Nobody holds that post. Nothing was claimed.'],
    [{ ok: true, op: 'status', of: 'm3', mine: false, askedOf: ['ann'], askedWho: 'ann', askedMinutes: 12 }, "Nobody holds that post, but it asks ann first, for up to 12 more minutes, so anyone else's claim is refused for now. Nothing was claimed."],
    [{ ok: true, op: 'status', of: 'm3', mine: false, askedOf: ['ann', 'cy'], askedWho: 'ann or cy', askedMinutes: 1 }, "Nobody holds that post, but it asks ann or cy first, for up to 1 more minute, so anyone else's claim is refused for now. Nothing was claimed."],
  ];
  for (const [reply, said] of answers) {
    await withStub(() => reply, async (port, seen) => {
      const out = await claim(port, seen, ['p', 'm3', '--status']);
      assert.equal(seen[seen.length - 1].body.claim, 'status');
      assert.equal(out.stdout, '  ' + said + '\n');
      assert.equal(out.code, 0);
    });
  }
});

test('kosmos#8721: a refused status check says it could not check, exit 1', { skip: SKIP_POSIX_SHELL }, () =>
  withStub(() => ({ ok: false, because: 'there is no post by that id in this room' }), async (port, seen) => {
    const out = await claim(port, seen, ['p', 'm9', '--status']);
    assert.equal(out.code, 1);
    assert.match(out.stdout + out.stderr, /Could not check: there is no post by that id in this room\./);
  }));

test('kosmos#8721: --status with --release is a usage error that sends nothing', { skip: SKIP_POSIX_SHELL }, () =>
  withStub(() => ({ ok: true, op: 'status' }), async (port, seen) => {
    const out = await claim(port, seen, ['p', 'm3', '--status', '--release']);
    assert.equal(out.code, 2);
    assert.equal(seen.length, 0);
    assert.match(out.stdout + out.stderr, /plain claim TAKES the post; --status only says who holds it/);
  }));

/* kosmos#8721: a status check whose answer is lost changed nothing, so it exits 1 (never the claim's 3) and never says
   it may have happened. A board that reads the request and hangs up (curl 52), and one that never answers (curl 28,
   after the claim's 15 s limit). */
function withSilentBoard(mode, fn) {
  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url.startsWith('/api/react')) {
      req.resume();
      req.on('end', () => { if (mode === 'hangup') req.socket.destroy(); /* 'silent': never answers */ });
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<title>Kosmos</title>Agent Workforce');
  });
  return new Promise((resolve, reject) => {
    server.listen(0, '127.0.0.1', async () => {
      let failure = null;
      try { await fn(server.address().port); } catch (e) { failure = e; }
      server.closeAllConnections();
      server.close(() => (failure ? reject(failure) : resolve()));
    });
  });
}

test('kosmos#8721: a status check cut off (curl 52) exits 1 and says it could not tell who holds the post, not that it may have happened', { skip: SKIP_POSIX_SHELL }, () =>
  withSilentBoard('hangup', async (port) => {
    const out = await claim(port, [], ['p', 'm3', '--status']);
    assert.equal(out.code, 1, out.stdout + out.stderr);
    assert.match(out.stdout + out.stderr, /tell who holds that post/);
    assert.doesNotMatch(out.stdout + out.stderr, /may still have happened|may have happened/);
  }));

test('kosmos#8721: a status check that times out (curl 28) exits 1 and says nothing was claimed', { skip: SKIP_POSIX_SHELL, timeout: 40000 }, () =>
  withSilentBoard('silent', async (port) => {
    // Its own run: the shared runCli kills the CLI at 15 s, the same moment curl's -m 15 ends, so curl must win here.
    const env = { ...process.env, AGENT_WORKFORCE_DATA: DATA, KOSMOS_PORT: String(port), TMUX_PANE: '%42' };
    const out = await new Promise((resolve, reject) => {
      execFile(CLI, ['claim', 'p', 'm3', '--status'], { env, timeout: 30000 }, (err, stdout, stderr) => {
        if (err && typeof err.code !== 'number') { reject(new Error('no exit code: ' + (err.signal || err.code))); return; }
        resolve({ code: err ? err.code : 0, stdout: stdout || '', stderr: stderr || '' });
      });
    });
    assert.equal(out.code, 1, out.stdout + out.stderr);
    assert.match(out.stdout, /could not tell who holds that post\. Nothing was claimed; run the same command again\./);
  }));
