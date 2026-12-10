'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10651: `kosmos claim <project> m3,m4,m5 [--release | --status | --say]` claims a run of the person's posts in one
 * command. Each id goes through the one-post claim in turn (its lines marked [mN]); one refused post never stops the
 * others; the exit is 0 when every post is yours, 4 when the only refusals are posts that are someone else's. Several
 * won says how to answer them in one post (kosmos post --in-reply-to m3,m4,m5, which marks each answered, kosmos#9422).
 * Under --say every post is claimed first and what you will say goes to the room once, only if at least one is yours.
 * Harness from cli.claimsay-9937.test.js.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-cli-claimmany-10651-'));
process.on('exit', () => { try { fs.rmSync(DATA, { recursive: true, force: true }); } catch { /* best effort */ } });
const CLI = path.join(__dirname, 'install', 'kosmos');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');
const PLACED = { delivery: { state: 'placed', outcomes: { ann: 'woken' } } };
const HELD = (of) => ({ ok: false, of, claimedBy: 'ann', claimedAt: '2026-12-09T23:00:00.000Z', because: 'ann claimed that post 3 minutes ago, so do not post that you are taking it' });
const WON = (of) => ({ ok: true, op: 'add', emoji: '\u{1F64B}', of });

/* A board that records every POST in order and answers /api/react with `claimReply(body)`, so each id can differ. */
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
        const [code, reply] = route === '/api/react' ? [200, claimReply(body)] : postReply();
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
    const kill = setTimeout(() => child.kill('SIGKILL'), 30000);
    child.stdout.on('data', (c) => (stdout += c));
    child.stderr.on('data', (c) => (stderr += c));
    child.on('error', reject);
    child.on('close', (code, signal) => {
      clearTimeout(kill);
      const got = { code };
      if (typeof got.code !== 'number') { reject(new Error('the CLI gave no exit code (' + signal + '). ' + stderr)); return; }
      resolve({ code: got.code, stdout, stderr, all: stdout + stderr });
    });
    child.stdin.end(input == null ? '' : input);
  });
}
const reacts = (seen) => seen.filter((s) => s.route === '/api/react');

test('kosmos#10651: three posts claimed in one command, each in turn, and how to answer them in one post', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard((b) => WON(b.of), async (port, seen) => {
    const out = await claim(port, ['launch', 'm3,m4,m5']);
    assert.deepEqual(reacts(seen).map((s) => [s.body.of, s.body.claim, s.body.project]), [['m3', 'claim', 'launch'], ['m4', 'claim', 'launch'], ['m5', 'claim', 'launch']]);
    for (const id of ['m3', 'm4', 'm5']) assert.match(out.all, new RegExp('\\[' + id + '\\] Claimed: that post is yours'), out.all);
    assert.ok(out.all.includes('kosmos post --in-reply-to m3,m4,m5 launch'), 'it does not say how to answer all three in one post: ' + out.all);
    assert.equal(seen.filter((s) => s.route === '/api/post').length, 0, 'a plain claim posted something');
    assert.equal(out.code, 0, out.all);
  }));

test('kosmos#10651: a post someone else holds does not stop the others; it is named, and the exit is 4', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard((b) => (b.of === 'm4' ? HELD(b.of) : WON(b.of)), async (port, seen) => {
    const out = await claim(port, ['launch', 'm3,m4,m5']);
    assert.deepEqual(reacts(seen).map((s) => s.body.of), ['m3', 'm4', 'm5'], 'a refused post stopped the rest');
    assert.match(out.all, /\[m4\] Not claimed: ann claimed that post/);
    assert.match(out.all, /Yours: m3,m5\. Not claimed: m4\./);
    assert.ok(out.all.includes('--in-reply-to m3,m5 launch'), 'the answer line names posts that are not yours: ' + out.all);
    assert.equal(out.code, 4, out.all);
  }));

test('kosmos#10651: --say claims every post first, then posts once, only for the ones won', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard((b) => (b.of === 'm4' ? HELD(b.of) : WON(b.of)), async (port, seen) => {
    const out = await claim(port, ['launch', 'm3,m4,m5', '--say'], 'Taking the two launch questions.');
    assert.deepEqual(seen.map((s) => s.route), ['/api/react', '/api/react', '/api/react', '/api/post'], 'not all claims first and then one post');
    assert.ok(JSON.stringify(seen[3].body).includes('Taking the two launch questions.'), JSON.stringify(seen[3].body));
    // Review 1: once it is posted the exit is 0 (4 under --say means nothing was posted), and a rerun is warned off.
    assert.match(out.all, /What you will say was posted, for m3,m5\. Do not run this command again: claim m4 with kosmos claim launch m4, without --say\./);
    assert.ok(!out.all.includes('Say in the room what you are doing with it'), 'it tells the agent to say something it is posting for them: ' + out.all);
    assert.equal(out.code, 0, out.all);
  }));

test('kosmos#10651: under --say a post that fails after the claims names the won posts to give back', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard((b) => WON(b.of), async (port, seen) => {
    const out = await claim(port, ['launch', 'm3,m4', '--say'], 'Taking these.');
    assert.equal(seen.filter((s) => s.route === '/api/post').length >= 1, true, 'it never tried to post');
    assert.ok(out.all.includes('kosmos claim launch m3,m4 --release gives the claim back'), out.all);
    assert.ok(!out.all.includes('What you will say was posted'), 'it said posted after a failed post: ' + out.all);
    assert.notEqual(out.code, 0, out.all);
  }, () => [500, { error: 'the board could not save that post' }]));

test('kosmos#10651: --say with none of the posts won posts nothing', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard((b) => HELD(b.of), async (port, seen) => {
    const out = await claim(port, ['launch', 'm3,m4', '--say'], 'Taking these.');
    assert.equal(reacts(seen).length, 2);
    assert.equal(seen.filter((s) => s.route === '/api/post').length, 0, 'it posted with nothing won');
    assert.match(out.all, /None of those posts is yours, so nothing was posted\./);
    assert.equal(out.code, 4, out.all);
  }));

test('kosmos#10651: --status and --release go to every post', { skip: SKIP_POSIX_SHELL }, async () => {
  await withBoard(() => ({ ok: true, op: 'status' }), async (port, seen) => {
    const out = await claim(port, ['launch', 'm3,m4', '--status']);
    assert.deepEqual(reacts(seen).map((s) => [s.body.of, s.body.claim]), [['m3', 'status'], ['m4', 'status']]);
    assert.match(out.all, /\[m3\] Nobody holds that post\./);
    assert.equal(out.code, 0, out.all);
  });
  await withBoard(() => ({ ok: true, op: 'remove' }), async (port, seen) => {
    const out = await claim(port, ['launch', 'm3,m4', '--release']);
    assert.deepEqual(reacts(seen).map((s) => [s.body.of, s.body.claim]), [['m3', 'release'], ['m4', 'release']]);
    assert.equal(out.code, 0, out.all);
  });
});

test('kosmos#10651: a list that is not post ids claims nothing; a repeated id is claimed once; more than 20 is refused', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard((b) => WON(b.of), async (port, seen) => {
    for (const bad of ['m3,x4', 'm3,,m4', 'm3, m4', 'm3,*', 'm3,', ',m3', 'm3,m4\nm5']) {
      const out = await claim(port, ['launch', bad]);
      assert.equal(out.code, 2, bad + ': ' + out.all);
      assert.match(out.all, /like m12,m13,m14\. Nothing was claimed\./, bad);
    }
    assert.equal(reacts(seen).length, 0, 'a bad list claimed something');
    const twice = await claim(port, ['launch', 'm3,m3,m4']);
    assert.deepEqual(reacts(seen).map((s) => s.body.of), ['m3', 'm4'], 'a repeated id was claimed twice');
    assert.equal(twice.code, 0);
    const many = Array.from({ length: 21 }, (_, i) => 'm' + (i + 1)).join(',');
    const over = await claim(port, ['launch', many]);
    assert.equal(over.code, 2);
    assert.equal(reacts(seen).length, 2, 'more than 20 claimed something');
  }));

test('kosmos#10651 CONTROL: one post id claims as before, with no [mN] marks and no answer line', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard((b) => WON(b.of), async (port, seen) => {
    const out = await claim(port, ['launch', 'm3']);
    assert.equal(reacts(seen).length, 1);
    assert.match(out.stdout, /^\s*Claimed: that post is yours, and the room shows it\. Say in the room what you are doing with it\./);
    assert.ok(!out.all.includes('[m3]') && !out.all.includes('--in-reply-to'), out.all);
    assert.equal(out.code, 0);
  }));

test('kosmos#10651 review 2: a real failure beside a refusal that is someone else\'s exits with the failure, not 4', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard((b) => (b.of === 'm3' ? HELD(b.of) : b.of === 'm4' ? { ok: false, error: 'that post is not in this project' } : WON(b.of)), async (port, seen) => {
    const out = await claim(port, ['launch', 'm3,m4,m5']);
    assert.deepEqual(reacts(seen).map((s) => s.body.of), ['m3', 'm4', 'm5']);
    assert.notEqual(out.code, 0, out.all);
    assert.notEqual(out.code, 4, 'a failure that is not someone else\'s read as 4: ' + out.all);
  }));

test('kosmos#10651 review 2: --say with every post won says it was posted, and exits 0', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard((b) => (b.of === 'm4' ? { ok: true, op: 'already', of: 'm4' } : WON(b.of)), async (port, seen) => {
    const out = await claim(port, ['launch', 'm3,m4', '--say'], 'Taking both.');
    assert.equal(seen.filter((s) => s.route === '/api/post').length, 1);
    assert.match(out.all, /\[m4\] That post is already yours\./);
    assert.match(out.all, /What you will say was posted\.\s*$/);
    assert.ok(!out.all.includes('Do not run this command again'), out.all);
    assert.equal(out.code, 0, out.all);
  }));
