'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10591: `kosmos msg leo,raph,april "..."` sends one message to several agents. The CLI sends the names as a JSON
 * list and prints the board's own lines, one per agent, with an exit code from the board's outcome. Same harness as
 * cli.msg-stdin-2909.test.js; the stub answers in the route's shape, made by JSON.stringify, so the parsing is tested
 * against real JSON escaping (a quote and a line break inside the lines).
 *
 *   node --test cli.groupmsg-10591.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const os = require('node:os');
// A fresh data root, so the live board's token never travels to this test's stub board (#4796).
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-cli-groupmsg-10591-'));
process.on('exit', () => { try { fs.rmSync(DATA, { recursive: true, force: true }); } catch { /* best effort */ } });

const CLI = path.join(__dirname, 'install', 'kosmos');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');

function runCli(args, env, input) {
  return new Promise((resolve, reject) => {
    const child = execFile(CLI, args, { env, timeout: 20000 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code (' + (err.signal || err.code) + ')')); return; }
      resolve({ code: err ? err.code : 0, stdout: stdout || '', stderr: stderr || '' });
    });
    child.stdin.end(input === undefined ? '' : input);
  });
}

function withStubBoard(reply, fn) {
  const seen = [];
  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url.startsWith('/api/msg')) {
      const chunks = [];
      req.on('data', (d) => chunks.push(d));
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        try { seen.push(JSON.parse(raw)); } catch { seen.push({ _unparsable: raw }); }
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(typeof reply === 'string' ? reply : JSON.stringify(reply));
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

const envFor = (port) => ({ ...process.env, AGENT_WORKFORCE_DATA: DATA, KOSMOS_PORT: String(port), TMUX_PANE: '%42' });
/* The route's answer: { group: { id, at, results, outcome, report } }, report last (the CLI reads it from the end). */
const groupReply = (outcome, lines) => ({ group: { id: 'm40', at: '2026-12-09T15:00:00.000Z', results: [{ to: 'mara', state: 'placed', id: 'm41' }], outcome, report: lines.join('\n') }});

test('kosmos#10591: names joined by commas go as a list, and the board\'s lines are printed one per agent', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard(groupReply('all', ['mara: placed (m41)', 'raph: placed (m42)', 'april: queued, it is mid-task (m43)']), async (port, seen) => {
    const out = await runCli(['msg', 'mara,raph,april', 'the 3pm release is held'], envFor(port));
    assert.equal(out.code, 0, out.stdout + out.stderr);
    assert.deepEqual(seen[0].to, ['mara', 'raph', 'april']);
    assert.equal(seen[0].text, 'the 3pm release is held');
    const said = out.stdout + out.stderr;
    assert.match(said, /One message, m40, to mara,raph,april:/);
    assert.match(said, /\n\s+mara: placed \(m41\)\n\s+raph: placed \(m42\)\n\s+april: queued, it is mid-task \(m43\)/);
  }));

test('kosmos#10591: spaces around the names are dropped, and an empty name between commas is skipped', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard(groupReply('all', ['mara: placed (m41)']), async (port, seen) => {
    const out = await runCli(['msg', 'mara, raph,,april ', 'held'], envFor(port));
    assert.equal(out.code, 0, out.stdout + out.stderr);
    assert.deepEqual(seen[0].to, ['mara', 'raph', 'april']);
  }));

test('kosmos#10591 control: one name still goes as one name, not a list', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard('{"delivery":{"state":"placed","id":"m9"}}', async (port, seen) => {
    const out = await runCli(['msg', 'mara', 'held'], envFor(port));
    assert.equal(out.code, 0, out.stdout + out.stderr);
    assert.equal(seen[0].to, 'mara');
  }));

test('kosmos#10591: a quote inside a line arrives as a quote, not an escape', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard(groupReply('some', ['mara: placed (m41)', 'nobody: not delivered, we cannot see an agent by exactly this name; the closest agent name is "mara"']), async (port) => {
    const out = await runCli(['msg', 'mara,nobody', 'held'], envFor(port));
    const said = out.stdout + out.stderr;
    assert.match(said, /nobody: not delivered, we cannot see an agent by exactly this name; the closest agent name is "mara"/);
    assert.doesNotMatch(said, /\\"/);
  }));

test('kosmos#10591: the exit code follows the outcome: some 1 (safe to send again), maybe 3 (do not), none 1', { skip: SKIP_POSIX_SHELL }, async () => {
  await withStubBoard(groupReply('some', ['mara: placed (m41)', 'raph: not delivered, x']), async (port) => {
    // Safe to send again only while a send id is kept: a home with app/ in it makes one (install/kosmos _msg_send_id).
    const withId = path.join(DATA, 'khome-10591-some');
    fs.mkdirSync(path.join(withId, 'app'), { recursive: true });
    const out = await runCli(['msg', 'mara,raph', 'held'], { ...envFor(port), KOSMOS_HOME: withId });
    assert.equal(out.code, 1);
    assert.match(out.stdout + out.stderr, /Sending the same command again is safe/);
    const noId = path.join(DATA, 'khome-10591-some-noid');
    fs.mkdirSync(noId, { recursive: true });
    const bare = await runCli(['msg', 'mara,raph', 'held again'], { ...envFor(port), KOSMOS_HOME: noId });
    assert.equal(bare.code, 1);
    assert.doesNotMatch(bare.stdout + bare.stderr, /Sending the same command again is safe/);
    assert.match(bare.stdout + bare.stderr, /Send it to an agent whose line says not delivered on its own/);
  });
  await withStubBoard(groupReply('maybe', ['mara: not confirmed, y (m41)', 'raph: placed (m42)']), async (port) => {
    const out = await runCli(['msg', 'mara,raph', 'held'], envFor(port));
    assert.equal(out.code, 3);
    assert.match(out.stdout + out.stderr, /Do not send the same command again: .* An agent whose line says not delivered can be sent it on its own/);
  });
  await withStubBoard(groupReply('none', ['mara: not delivered, x', 'raph: not delivered, x']), async (port) => {
    const out = await runCli(['msg', 'mara,raph', 'held'], envFor(port));
    assert.equal(out.code, 1);
    assert.doesNotMatch(out.stdout + out.stderr, /Sending the same command again is safe/);
  });
});

test('kosmos#10591: the board refusing the set is said in its words, with nothing sent', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard({ group: { refused: 'that is 21 agents, and one message reaches at most 20 (for more, post in a project room)' } }, async (port) => {
    const out = await runCli(['msg', 'mara,raph', 'held'], envFor(port));
    assert.equal(out.code, 1);
    assert.match(out.stdout + out.stderr, /Nothing was sent: that is 21 agents, and one message reaches at most 20/);
  }));

test('kosmos#10591: --in-reply-to with a list of names is refused before anything is sent', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard(groupReply('all', ['x']), async (port, seen) => {
    const out = await runCli(['msg', '--in-reply-to', 'm12', 'mara,raph', 'held'], envFor(port));
    assert.equal(out.code, 2);
    assert.match(out.stdout + out.stderr, /--in-reply-to answers the one agent/);
    assert.equal(seen.length, 0);
  }));

test('kosmos#10591: an older board that reads the list as one name refuses it, and the CLI says the board may be older', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard('{"delivery":{"state":"could_not","because":"we cannot see an agent by exactly this name","id":null}}', async (port) => {
    const out = await runCli(['msg', 'mara,raph', 'held'], envFor(port));
    assert.equal(out.code, 1);
    assert.match(out.stdout + out.stderr, /This Kosmos may be older than one message to several agents/);
  }));

test('kosmos#10591: on a board serving another Kosmos, a group is not kept in the outbox (it delivers to one agent each)', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard('{"wrongWorld":true}', async (port) => {
    const out = await runCli(['msg', 'mara,raph', 'held'], envFor(port));
    assert.equal(out.code, 1);
    assert.match(out.stdout + out.stderr, /a message to several agents is not kept for later/);
    assert.equal(fs.existsSync(path.join(DATA, 'outbox')) && fs.readdirSync(path.join(DATA, 'outbox')).length > 0, false, 'the group was kept in the outbox');
  }));

test('kosmos#10591: a refusal with an escaped quote in it is printed whole, as a quote', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard({ group: { refused: 'the name "ra?ph" has characters no agent name has, so nothing was sent' } }, async (port) => {
    const out = await runCli(['msg', 'mara,raph', 'held'], envFor(port));
    assert.equal(out.code, 1);
    assert.match(out.stdout + out.stderr, /Nothing was sent: the name "ra\?ph" has characters no agent name has, so nothing was sent\./);
  }));

test('kosmos#10591: a backslash in a line is printed as one, and a backslash before n is not a line break', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard(groupReply('all', ['mara: placed, see C:\\new\\path (m41)', 'raph: placed (m42)']), async (port) => {
    const out = await runCli(['msg', 'mara,raph', 'held'], envFor(port));
    assert.equal(out.code, 0, out.stdout + out.stderr);
    const said = out.stdout + out.stderr;
    assert.ok(said.includes('mara: placed, see C:\\new\\path (m41)'), said);
    assert.match(said, /\n\s+raph: placed \(m42\)/);
  }));

test('kosmos#10591: a group refused for another reason (a token) does not say the board may be older', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard('{"delivery":{"state":"could_not","because":"this agent token is not yours","id":null}}', async (port) => {
    const out = await runCli(['msg', 'mara,raph', 'held'], envFor(port));
    assert.equal(out.code, 1);
    assert.match(out.stdout + out.stderr, /Not delivered: this agent token is not yours/);
    assert.doesNotMatch(out.stdout + out.stderr, /may be older/);
  }));

test('kosmos#10591: an agent named error in a group answer is a line, not a refused request', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard({ group: { id: 'm40', at: '2026-12-09T15:00:00.000Z', results: [{ to: 'mara', state: 'placed', id: 'm41' }, { to: 'error', state: 'placed', id: 'm42' }], outcome: 'all', report: 'mara: placed (m41)\nerror: placed (m42)' } }, async (port) => {
    const out = await runCli(['msg', 'mara,error', 'held'], envFor(port));
    const said = out.stdout + out.stderr;
    assert.equal(out.code, 0, said);
    assert.doesNotMatch(said, /refused that request/);
    assert.match(said, /error: placed \(m42\)/);
  }));

test('kosmos#10591: a group answer whose report cannot be read says so instead of printing nothing', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard({ group: { id: 'm40', outcome: 'all', report: 'mara: placed (m41)', extra: 1 } }, async (port) => {
    const out = await runCli(['msg', 'mara,raph', 'held'], envFor(port));
    assert.match(out.stdout + out.stderr, /its line for each agent could not be read/);
  }));

test('kosmos#10591: a stray comma around one name sends to that one agent, not a list', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard('{"delivery":{"state":"placed","id":"m7"}}', async (port, seen) => {
    await runCli(['msg', 'leo, ', 'held'], envFor(port));
    assert.equal(seen[0].to, 'leo');
  }));

/* kosmos#10591 slice 2: --status on a group id. The route answers with the engine's sentence (engine/msgstatus.js),
   its lines joined by a line break, which JSON.stringify writes as \n; the CLI prints one line each. */
test('kosmos#10591 slice 2: --status on a group id prints the board\'s lines one per copy', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard({ found: true, group: true, id: 'm40', from: 'leo', copies: [], sentence: 'Message m40 was sent to several agents, one copy each with its own id:\nm41: mara started a turn after your message arrived (x) and finished it at y.\nm42: Message m42 has not been typed to kai (its record reads held).' }, async (port, seen) => {
    const out = await runCli(['msg', '--status', 'm40'], envFor(port));
    assert.equal(out.code, 0, out.stdout + out.stderr);
    assert.equal(seen[0].id, 'm40');
    const said = out.stdout + out.stderr;
    assert.match(said, /Message m40 was sent to several agents, one copy each with its own id:\n\s*m41: mara started a turn .*\n\s*m42: Message m42 has not been typed to kai/);
    assert.doesNotMatch(said, /\\n/);
  }));

test('kosmos#10591 slice 2 control: a one-line --status answer prints as before', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard({ found: true, id: 'm41', status: 'not_yet', sentence: 'mara has not started or finished a turn since your message arrived, so it has not read it yet.' }, async (port) => {
    const out = await runCli(['msg', '--status', 'm41'], envFor(port));
    assert.equal(out.code, 0, out.stdout + out.stderr);
    assert.equal((out.stdout + out.stderr).trim(), 'mara has not started or finished a turn since your message arrived, so it has not read it yet.');
  }));

test('kosmos#10591 slice 2: after a group send, the group\'s id is the one --status takes', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard(groupReply('all', ['mara: placed (m41)', 'raph: placed (m42)']), async (port) => {
    const out = await runCli(['msg', 'mara,raph', 'held'], envFor(port));
    assert.equal(out.code, 0, out.stdout + out.stderr);
    const said = out.stdout + out.stderr;
    assert.match(said, /kosmos msg --status m40 says later how each agent took it\./);
    assert.doesNotMatch(said, /takes each agent's own id/);
  }));

test('kosmos#10591 slice 2: when no copy was recorded, the CLI does not point at --status', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard(groupReply('none', ['mara: not delivered, the hourly limit is reached', 'raph: not delivered, x']), async (port) => {
    const out = await runCli(['msg', 'mara,raph', 'held'], envFor(port));
    assert.equal(out.code, 1, out.stdout + out.stderr);
    assert.doesNotMatch(out.stdout + out.stderr, /--status/);
  }));

test('kosmos#10591 slice 2: a group the board never answered prints its send id, which --status takes', { skip: SKIP_POSIX_SHELL }, async () => {
  let posts = 0;
  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url.startsWith('/api/msg')) { posts += 1; req.on('data', () => {}); req.on('end', () => req.socket.destroy()); return; }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<title>Kosmos</title>Agent Workforce');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    // A send id is made only where the app is installed (install/kosmos _msg_send_id): a home with app/ in it.
    const home = path.join(DATA, 'khome-10591');
    fs.mkdirSync(path.join(home, 'app'), { recursive: true });
    const out = await runCli(['msg', 'mara,raph', 'held'], { ...envFor(server.address().port), KOSMOS_HOME: home });
    const said = out.stdout + out.stderr;
    assert.equal(out.code, 3, said);
    const m = said.match(/Its send id is ([0-9a-f]{32}): kosmos msg --status ([0-9a-f]{32}) says which agents it reached\./);
    assert.ok(m, said);
    assert.equal(m[1], m[2]);
    assert.ok(posts >= 1);
  } finally { await new Promise((resolve) => server.close(resolve)); }
});

/* kosmos#10591 slice 2b: kosmos msg --corrects <id> <words>. */
test('kosmos#10591 slice 2b: --corrects sends the id and the words, and no agent', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard(groupReply('all', ['mara: placed (m51)', 'raph: placed (m52)']), async (port, seen) => {
    const out = await runCli(['msg', '--corrects', 'm40', 'the release is at 4pm'], envFor(port));
    assert.equal(out.code, 0, out.stdout + out.stderr);
    assert.equal(seen[0].corrects, 'm40');
    assert.equal(seen[0].text, 'the release is at 4pm');
    assert.equal('to' in seen[0], false);
    assert.match(out.stdout + out.stderr, /One message, m40, to whoever m40 went to:/);
  }));

test('kosmos#10591 slice 2b: --corrects for one agent, and with --stdin and --no-reply', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard('{"delivery":{"state":"placed","id":"m12"}}', async (port, seen) => {
    const out = await runCli(['msg', '--no-reply', '--corrects=m9', '--stdin'], envFor(port), 'meet at 4\n');
    assert.equal(out.code, 0, out.stdout + out.stderr);
    assert.equal(seen[0].corrects, 'm9');
    assert.equal(seen[0].text, 'meet at 4');
    assert.equal(seen[0].reply_expected, false);
    assert.match(out.stdout + out.stderr, /Placed with whoever m9 went to\./);
  }));

test('kosmos#10591 slice 2b: --corrects refuses a bad id and --in-reply-to beside it, and sends nothing', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard(groupReply('all', []), async (port, seen) => {
    const bad = await runCli(['msg', '--corrects', 'yesterday', 'x'], envFor(port));
    assert.equal(bad.code, 2);
    assert.match(bad.stdout + bad.stderr, /--corrects needs a message id, like m12/);
    const both = await runCli(['msg', '--in-reply-to', 'm3', '--corrects', 'm40', 'x'], envFor(port));
    assert.equal(both.code, 2);
    assert.match(both.stdout + both.stderr, /cannot also answer one/);
    const late = await runCli(['msg', 'mara', 'x', '--corrects', 'm40'], envFor(port));
    assert.equal(late.code, 2);
    assert.equal(seen.length, 0);
  }));

test('kosmos#10591 slice 2b: an empty --corrects is refused, not read as a message to the next word', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard(groupReply('all', []), async (port, seen) => {
    for (const args of [['msg', '--corrects', '', 'mara', 'x'], ['msg', '--corrects=', 'mara', 'x']]) {
      const out = await runCli(args, envFor(port));
      assert.equal(out.code, 2, out.stdout + out.stderr);
      assert.match(out.stdout + out.stderr, /--corrects needs a message id, like m12/);
    }
    assert.equal(seen.length, 0);
  }));

test('kosmos#10591 slice 2b: a correction with no send id is not asked again when the board drops the line', { skip: SKIP_POSIX_SHELL }, async () => {
  let posts = 0;
  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url.startsWith('/api/msg')) { posts += 1; req.on('data', () => {}); req.on('end', () => req.socket.destroy()); return; }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<title>Kosmos</title>Agent Workforce');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    // No app/ in this home, so no send id is made (install/kosmos _msg_send_id).
    const home = path.join(DATA, 'khome-10591-nosid');
    fs.mkdirSync(home, { recursive: true });
    const env = { ...envFor(server.address().port), KOSMOS_HOME: home };
    const out = await runCli(['msg', '--corrects', 'm40', 'held'], env);
    assert.equal(posts, 1, out.stdout + out.stderr);
    assert.equal(out.code, 3);
    assert.match(out.stdout + out.stderr, /Kosmos did not answer, and it is not asked again/);
    assert.doesNotMatch(out.stdout + out.stderr, /slow to answer/, 'a dropped line was called slow');
    const piped = await runCli(['msg', '--stdin', 'mara,raph'], env, 'the release is held');
    assert.match(piped.stdout + piped.stderr, /piped message may not have been sent; a copy is saved/);
    // Control: a plain message to one agent with no send id is asked once more.
    posts = 0;
    await runCli(['msg', 'mara', 'held'], env);
    assert.equal(posts, 2);
  } finally { await new Promise((resolve) => server.close(resolve)); }
});

test('kosmos#10591 slice 3: a late flag on a correction says it goes before the words, not before an agent name', { skip: SKIP_POSIX_SHELL }, async () => {
  const out = await runCli(['msg', '--corrects', 'm40', 'x', '--no-reply'], envFor(1));
  assert.equal(out.code, 2);
  assert.match(out.stdout + out.stderr, /--no-reply must come before the words: kosmos msg \[--no-reply\] --corrects <id>/);
  const plain = await runCli(['msg', 'mara', 'x', '--no-reply'], envFor(1));
  assert.match(plain.stdout + plain.stderr, /must come before the agent name/, 'CONTROL: a message to an agent still names the agent');
});
