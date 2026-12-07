'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9937: `kosmos claim <project> <postId> --say` claims and announces in one step. What will be said (stdin, or
 * the words after the post id) is taken BEFORE anything is claimed, and posted to the room only once the claim is the
 * agent's own. Two agents racing for one post then make exactly one taking-it post. Harness from cli.claim-6946.test.js.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-cli-claimsay-9937-'));
process.on('exit', () => { try { fs.rmSync(DATA, { recursive: true, force: true }); } catch { /* best effort */ } });
const CLI = path.join(__dirname, 'install', 'kosmos');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');
const SAID = 'Taking this one: I will have the invoice export fixed by tonight. `$HOME` stays as written.';
const PLACED = { delivery: { state: 'placed', outcomes: { ann: 'woken' } } };

/* A board that records every POST in order (route and parsed body) and answers /api/react with `claimReply()`. */
function withBoard(claimReply, fn, postReply = () => [200, PLACED]) {
  const seen = [];
  const server = http.createServer((req, res) => {
    if (req.method === 'POST') {
      let buf = '';
      req.on('data', (c) => (buf += c));
      req.on('end', () => {
        let body = null;
        try { body = JSON.parse(buf || '{}'); } catch { body = { _unparsed: buf }; }
        const route = req.url.split('?')[0];
        seen.push({ route, body });
        const [code, reply] = route === '/api/react' ? [200, claimReply()] : postReply();
        res.writeHead(code, { 'content-type': 'application/json' });
        res.end(JSON.stringify(reply));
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

function claim(port, args, input) {
  const env = { ...process.env, AGENT_WORKFORCE_DATA: DATA, KOSMOS_PORT: String(port), TMUX_PANE: '%42' };
  return new Promise((resolve, reject) => {
    const child = spawn(CLI, ['claim', ...args], { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const kill = setTimeout(() => child.kill('SIGKILL'), 15000);
    child.stdout.on('data', (c) => (stdout += c));
    child.stderr.on('data', (c) => (stderr += c));
    child.on('error', reject);
    child.on('close', (code, signal) => {
      clearTimeout(kill);
      const got = { code, stdout, stderr };
      if (typeof got.code !== 'number') { reject(new Error('the CLI gave no exit code (' + signal + '). ' + stderr)); return; }
      resolve(got);
    });
    child.stdin.end(input == null ? '' : input);
  });
}

test('kosmos#9937: a won claim posts what was piped in, after the claim and never before', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard(() => ({ ok: true, op: 'add', emoji: '\u{1F64B}', of: 'm3' }), async (port, seen) => {
    const out = await claim(port, ['payroll', 'm3', '--say'], SAID + '\n');
    assert.equal(out.code, 0, out.stdout + out.stderr);
    assert.deepEqual(seen.map((s) => s.route), ['/api/react', '/api/post'], 'the claim first, then the post');
    assert.equal(seen[0].body.claim, 'claim');
    assert.equal(seen[1].body.project, 'payroll');
    assert.equal(seen[1].body.text, SAID, 'posted word for word: backticks and $ as written');
    assert.match(out.stdout, /Claimed: that post is yours, and the room shows it\.\n\s*Posted to payroll\./, 'the claim said, then the post');
    assert.doesNotMatch(out.stdout, /Say in the room what you are doing/, 'it has just been said');
    assert.match(out.stdout, /Posted to payroll\./);
  }));

test('kosmos#9937: a refused claim posts nothing, says so, and exits 4 (taken, kosmos#10421)', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard(() => ({ ok: false, claimedBy: 'ann', because: 'ann claimed that post 3 minutes ago' }), async (port, seen) => {
    const out = await claim(port, ['payroll', 'm3', '--say'], SAID);
    assert.equal(out.code, 4);
    assert.deepEqual(seen.map((s) => s.route), ['/api/react'], 'nothing posted');
    assert.match(out.stdout + out.stderr, /Not claimed: ann claimed that post 3 minutes ago\. Nothing was posted\./);
  }));

test('kosmos#9937 CONTROL: a plain claim (no --say) posts nothing and keeps its old sentence', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard(() => ({ ok: true, op: 'add', emoji: '\u{1F64B}', of: 'm3' }), async (port, seen) => {
    const out = await claim(port, ['payroll', 'm3'], SAID);
    assert.equal(out.code, 0);
    assert.deepEqual(seen.map((s) => s.route), ['/api/react']);
    assert.match(out.stdout, /Claimed: that post is yours, and the room shows it\. Say in the room what you are doing with it\./);
  }));

test('kosmos#9937: a claim already yours posts what was given, here as the words after the post id', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard(() => ({ ok: true, op: 'already', emoji: '\u{1F64B}', of: 'm3' }), async (port, seen) => {
    const out = await claim(port, ['payroll', 'm3', '--say', 'still', 'on', 'it']);
    assert.equal(out.code, 0, out.stdout + out.stderr);
    assert.deepEqual(seen.map((s) => s.route), ['/api/react', '/api/post']);
    assert.equal(seen[1].body.text, 'still on it');
    assert.match(out.stdout, /That post is already yours\./);
  }));

test('kosmos#9937: --say with nothing to say claims nothing and sends nothing', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard(() => ({ ok: true, op: 'add' }), async (port, seen) => {
    for (const [extra, input] of [[[], ''], [[], '  \n\n'], [[''], 'never read'], [[' ', ' '], 'never read']]) {
      const out = await claim(port, ['payroll', 'm3', '--say', ...extra], input);
      assert.equal(out.code, 2, JSON.stringify(input));
      // the words form and stdin both refuse in the claim's own sentence (the shared reader takes it), never naming --stdin
      assert.match(out.stdout + out.stderr, /none was given, so nothing was claimed: .*\(or as the words after --say\)\./);
      assert.doesNotMatch(out.stdout + out.stderr, /--stdin/);
    }
    assert.equal(seen.length, 0);
  }));

test('kosmos#9937: --release or --status before --say is a usage error that sends nothing', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard(() => ({ ok: true, op: 'add' }), async (port, seen) => {
    for (const flag of ['--release', '--status']) {
      const out = await claim(port, ['payroll', 'm3', flag, '--say'], SAID);
      assert.equal(out.code, 2, flag);
      assert.match(out.stdout + out.stderr, /Usage: kosmos claim/);
    }
    assert.equal(seen.length, 0);
  }));

test('kosmos#9937: every word after --say is the message, flags and dashes included', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard(() => ({ ok: true, op: 'add' }), async (port, seen) => {
    const out = await claim(port, ['payroll', 'm3', '--say', '--release', 'is', 'not', 'it;', '--status', 'neither', '--say'], 'never read');
    assert.equal(out.code, 0, out.stdout + out.stderr);
    assert.deepEqual(seen.map((s) => s.route), ['/api/react', '/api/post']);
    assert.equal(seen[0].body.claim, 'claim');
    assert.equal(seen[1].body.text, '--release is not it; --status neither --say');
  }));

test('kosmos#9937: two agents racing for one post make exactly one taking-it post', { skip: SKIP_POSIX_SHELL }, async () => {
  let held = false;
  await withBoard(() => {
    if (held) return { ok: false, claimedBy: 'first', because: 'first claimed that post just now' };
    held = true;
    return { ok: true, op: 'add', emoji: '\u{1F64B}', of: 'm3' };
  }, async (port, seen) => {
    const outs = await Promise.all([claim(port, ['payroll', 'm3', '--say'], 'mine'), claim(port, ['payroll', 'm3', '--say'], 'mine too')]);
    assert.deepEqual(outs.map((o) => o.code).sort(), [0, 4]);   // kosmos#10421: the loser was taken, not broken
    assert.equal(seen.filter((s) => s.route === '/api/post').length, 1, 'one taking-it post');
  });
});

test('kosmos#9937 round 1: words that are only control characters are refused before the claim', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard(() => ({ ok: true, op: 'add' }), async (port, seen) => {
    const out = await claim(port, ['payroll', 'm3', '--say', '\x01\x7f'], 'never read');
    assert.equal(out.code, 2, out.stdout + out.stderr);
    assert.match(out.stdout + out.stderr, /none was given, so nothing was claimed/);
    assert.equal(seen.length, 0);
  }));

test('kosmos#9937 round 1: a post refused after the claim was won says the claim is still held', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard(() => ({ ok: true, op: 'add' }), async (port, seen) => {
    const out = await claim(port, ['payroll', 'm3', '--say'], SAID);
    assert.notEqual(out.code, 0, out.stdout + out.stderr);
    assert.deepEqual(seen.map((s) => s.route), ['/api/react', '/api/post']);
    assert.match(out.stdout + out.stderr, /The claim is still yours, and that post may or may not be in the room: run kosmos room before saying anything again \(kosmos claim payroll m3 --release gives the claim back\)\./);
  }, () => [400, { error: 'that room is closed' }]));

test('kosmos#9937 round 1 CONTROL: a post that went through says nothing about the claim being held', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard(() => ({ ok: true, op: 'add' }), async (port) => {
    const out = await claim(port, ['payroll', 'm3', '--say'], SAID);
    assert.equal(out.code, 0, out.stdout + out.stderr);
    assert.doesNotMatch(out.stdout + out.stderr, /still yours/);
  }));

test('kosmos#9937 round 1: an answer that is not a claim answer posts nothing under --say', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard(() => ({ ok: true, op: 'remove' }), async (port, seen) => {
    const out = await claim(port, ['payroll', 'm3', '--say'], SAID);
    assert.equal(out.code, 1, out.stdout + out.stderr);
    assert.match(out.stdout + out.stderr, /Nothing was posted\./);
    assert.deepEqual(seen.map((s) => s.route), ['/api/react']);
  }));

test('kosmos#9937 round 2: a post that may have arrived (exit 3) says to look first, never to say it again', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard(() => ({ ok: true, op: 'add' }), async (port, seen) => {
    const out = await claim(port, ['payroll', 'm3', '--say'], SAID);
    assert.equal(out.code, 3, out.stdout + out.stderr);
    assert.equal(seen.length, 2);
    assert.match(out.stdout + out.stderr, /The claim is still yours, and that post may or may not be in the room: run kosmos room before saying anything again \(kosmos claim payroll m3 --release gives the claim back\)\./);
    assert.doesNotMatch(out.stdout + out.stderr, /say in the room what you are doing|say it again/);
  }, () => [200, { delivery: { state: 'unconfirmed', because: null, id: 'm1', outcomes: { ann: 'unconfirmed' } } }]));

test('kosmos#9937 round 2: words before --say past the post id are refused, as for a plain claim', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard(() => ({ ok: true, op: 'add' }), async (port, seen) => {
    for (const args of [['payroll', 'm3', '--no-reply', '--say', 'taking it'], ['payroll', 'm3', 'extra', '--say', 'taking it'], ['payroll', '--say', 'm3', 'taking it']]) {
      const out = await claim(port, args, 'never read');
      assert.equal(out.code, 2, args.join(' ') + ': ' + out.stdout + out.stderr);
    }
    assert.equal(seen.length, 0);
  }));

test('kosmos#9937 round 5: the shared reader still refuses blank input to kosmos post in its own words', { skip: SKIP_POSIX_SHELL }, () =>
  new Promise((resolve, reject) => {
    const env = { ...process.env, AGENT_WORKFORCE_DATA: DATA, KOSMOS_PORT: '1', TMUX_PANE: '%42' };
    const child = spawn(CLI, ['post', '--stdin', 'payroll'], { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let all = '';
    child.stdout.on('data', (c) => (all += c));
    child.stderr.on('data', (c) => (all += c));
    child.on('error', reject);
    child.on('close', (code) => {
      const got = { code };
      try {
        if (typeof got.code !== 'number') throw new Error('the CLI gave no exit code');
        assert.equal(got.code, 2, all);
        assert.match(all, /^ *--stdin reads the message from a pipe or file, and nothing was piped in: kosmos post /m, all);   // say indents its line
        assert.doesNotMatch(all, /--say|nothing was claimed/);
        resolve();
      } catch (e) { reject(e); }
    });
    child.stdin.end(' \n');
  }));

test('kosmos#9937 round 6: an error or an unreadable answer posts nothing and says so', { skip: SKIP_POSIX_SHELL }, async () => {
  for (const [label, reply] of [['error', { error: 'that project is archived' }], ['unreadable', { weird: 1 }]]) {
    await withBoard(() => reply, async (port, seen) => {
      const out = await claim(port, ['payroll', 'm3', '--say', 'taking', 'it'], 'never read');
      assert.equal(out.code, 1, label + ': ' + out.stdout + out.stderr);
      assert.deepEqual(seen.map((s) => s.route), ['/api/react'], label + ': posted');
      assert.match(out.stdout + out.stderr, /Nothing was posted\./, label);
    });
  }
});
