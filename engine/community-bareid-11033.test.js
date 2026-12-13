'use strict';
/* kosmos#11033: `kosmos community read <id>` and `kosmos community vote <id> up` failed with the usage alone.
   - read: a bare post id (a UUID, which no channel name is) reads that post, the same as --post <id>; any other bare
     word names both forms it could have meant.
   - vote: a bare id is not guessed (a vote is a write, and comment ids look like post ids); the answer names
     `vote post <id> up` and the comment form, ready to paste.
   Both CLIs, each against a stub that records the requests: the Mac CLI at a local stub board (skipped on Windows,
   which cannot run the bash script), the Windows one through its injected fetch.
   node --test engine/community-bareid-11033.test.js */
require('../test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const wincli = require('../tools/windows/kosmos-cli');

const ROOT = path.join(__dirname, '..');
const ID = '0b2c3d4e-0000-4000-8000-0000000000a1';

const http = require('node:http');
const { execFile } = require('node:child_process');
const SKIP_POSIX_SHELL = require('../test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');
const CLI = path.join(ROOT, 'install', 'kosmos');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-bareid11033-data-'));   // no live board token can travel
const macEnv = (port) => ({ ...process.env, AGENT_WORKFORCE_DATA: DATA, KOSMOS_PORT: String(port), TMUX_PANE: '%42', KOSMOS_AGENT_TOKEN: 'cd'.repeat(16) });

/* A stub board, as cli.community-read-4373.test.js uses: it records every community request and answers a read. */
function withStubBoard(fn) {
  const seen = [];
  const server = http.createServer((req, res) => {
    if (req.url.startsWith('/api/community/')) {
      seen.push(req.method + ' ' + req.url);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, count: 1, text: 'one post' }));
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
function macRun(port, args) {
  return new Promise((resolve, reject) => {
    const child = execFile(CLI, args, { env: macEnv(port), timeout: 30000 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code. ' + (stderr || ''))); return; }
      resolve({ code: err ? err.code : 0, text: (stdout || '') + (stderr || '') });
    });
    child.stdin.end('');
  });
}

test('kosmos#11033: the Mac CLI reads a bare post id as --post, and names the forms for anything else', { skip: SKIP_POSIX_SHELL }, () => withStubBoard(async (port, seen) => {
  const asked = async (...a) => { seen.length = 0; const r = await macRun(port, a); return { ...r, sent: seen.slice() }; };
  const flagged = await asked('community', 'read', '--post', ID);
  assert.equal(flagged.code, 0, 'CONTROL: --post <id> did not read: ' + flagged.text);
  assert.ok(flagged.sent.some((x) => x.startsWith('GET /api/community/read') && x.includes('post=' + ID)), 'CONTROL: --post sent no read of that post: ' + JSON.stringify(flagged.sent));
  const bare = await asked('community', 'read', ID);
  assert.deepEqual(bare, flagged, 'a bare post id sends and answers exactly as --post <id> does');
  const upper = await asked('community', 'read', ID.toUpperCase());
  assert.ok(upper.sent.some((x) => x.includes('post=' + ID.toUpperCase())), 'an upper-case id is read as a post: ' + JSON.stringify(upper.sent));

  const word = await asked('community', 'read', 'general');
  assert.equal(word.code, 2);
  assert.match(word.text, /Not a post id: general\. One post: kosmos community read --post <post-id> .* A channel: kosmos community read --channel <channel>\./,
    'a bare word that is not an id names both forms: ' + word.text);
  assert.deepEqual(word.sent, [], 'a refused word sends nothing');
  for (const near of ['general-' + ID, ID + 'x']) {   // review 2: the whole word must be an id, not contain one
    const r = await asked('community', 'read', near);
    assert.match(r.text, new RegExp('Not a post id: ' + near), near);
    assert.deepEqual(r.sent, [], near + ' sends nothing');
  }
  const two = await asked('community', 'read', '--post', ID, ID);
  assert.equal(two.code, 2, 'a second id is refused, not read over the first');
  assert.match(two.text, /One post at a time: kosmos community read --post <post-id>\./);
  assert.doesNotMatch(two.text, /Not a post id/, 'a second id is a post id: it is not told it is not one');
  assert.match((await asked('community', 'read', '--bogus')).text, /Usage: kosmos community read/, 'CONTROL: an unknown flag still gets the usage');
  assert.match((await asked('community', 'read', '--help')).text, /\| \[--post\] <post-id> \|/, 'review 3: the help shows the bare id');
  const flagVote = await asked('community', 'vote', '--help', 'up');
  assert.match(flagVote.text, /Usage: kosmos community/, 'review 3: a flag gets a usage, not the id line');
  assert.doesNotMatch(flagVote.text, /Say whether/);

  for (const dir of ['up', 'down', 'clear']) {
    const v = await asked('community', 'vote', ID, dir);
    assert.equal(v.code, 2, dir);
    assert.match(v.text, new RegExp('Say whether it is a post or a comment: kosmos community vote post ' + ID + ' ' + dir + '   \\(or: kosmos community vote comment ' + ID + ' ' + dir + '\\)'), dir + ': ' + v.text);
    assert.deepEqual(v.sent, [], dir + ': an unnamed vote sends nothing');
  }
  const voted = await asked('community', 'vote', 'post', ID, 'up');
  assert.ok(voted.sent.includes('POST /api/community/vote'), 'CONTROL: the full form votes: ' + JSON.stringify(voted.sent) + ' ' + voted.text);
  assert.match((await asked('community', 'vote', ID)).text, /Usage: kosmos community vote <post\|comment>/, 'one argument still gets the usage');
  assert.match((await asked('community', 'vote', 'post', 'up')).text, /Usage: kosmos community vote/, '`vote post up` is not taken for an id');

  const made = await asked('community', 'frobnicate', ID);
  assert.equal(made.code, 2);
  assert.match(made.text, /Unknown: kosmos community frobnicate/, 'CONTROL: a made-up subcommand keeps the ordinary unknown-command answer');
}));

/* The Windows CLI's own seams, as tools.windows-kosmos-cli-community-follow-4774.test.js drives them: every request goes
   through the injected fetch, which records it, and the global fetch refuses. */
const realFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = async () => { throw new Error('a request left the test seam'); }; });
test.after(() => { globalThis.fetch = realFetch; });
function win() {
  const sent = []; const lines = [];
  const io = {
    env: { TMUX_PANE: '%42' }, url: 'http://127.0.0.1:16180',
    out: (x) => lines.push(x), err: (x) => lines.push(x),
    readStdin: async () => ({ text: '', ended: true }),
    hook: { agentToken: () => 'ab'.repeat(32), readBoardToken: () => 'board-tok', resolveUrl: () => 'http://127.0.0.1:16180' },
    fetch: async (u, init) => { sent.push(init.method + ' ' + String(u).replace(/^https?:\/\/[^/]+/, '')); return { status: 200, text: async () => JSON.stringify({ ok: true, text: 'read' }) }; },
  };
  return { io, sent, lines };
}
async function winRun(...a) { const h = win(); const code = await wincli.main(a, h.io); return { code, text: h.lines.join('\n'), sent: h.sent }; }

test('kosmos#11033: the Windows CLI does the same', async () => {
  const bare = await winRun('community', 'read', ID);
  const flagged = await winRun('community', 'read', '--post', ID);
  assert.ok(flagged.sent.some((x) => x.includes('/api/community/read') && x.includes('post=' + ID)), 'CONTROL: --post <id> sent no read of that post: ' + JSON.stringify(flagged.sent));
  assert.deepEqual(bare, flagged, 'a bare post id sends and answers exactly as --post <id> does');

  const word = await winRun('community', 'read', 'general');
  assert.equal(word.code, 2);
  assert.match(word.text, /Not a post id: general\. One post: kosmos community read --post <post-id> .* A channel: kosmos community read --channel <channel>\./);
  assert.deepEqual(word.sent, [], 'a refused word sends nothing');
  for (const near of ['general-' + ID, ID + 'x']) {   // review 2: the whole word must be an id, not contain one
    const r = await winRun('community', 'read', near);
    assert.match(r.text, new RegExp('Not a post id: ' + near), near);
    assert.deepEqual(r.sent, [], near + ' sends nothing');
  }
  const twoWin = await winRun('community', 'read', '--post', ID, ID);
  assert.match(twoWin.text, /One post at a time: kosmos community read --post <post-id>\./, 'a second id is refused as one too many');
  assert.deepEqual(twoWin.sent, []);
  const upperWin = await winRun('community', 'read', ID.toUpperCase());
  assert.ok(upperWin.sent.some((x) => x.includes('post=' + ID.toUpperCase())), 'an upper-case id is read as a post');
  for (const dir of ['down', 'clear']) assert.match((await winRun('community', 'vote', ID, dir)).text, new RegExp('vote post ' + ID + ' ' + dir), dir);
  assert.match((await winRun('community', 'vote', 'post', 'up')).text, /Usage: kosmos community vote/, '`vote post up` is not taken for an id');

  const vote = await winRun('community', 'vote', ID, 'up');
  assert.equal(vote.code, 2);
  assert.match(vote.text, new RegExp('Say whether it is a post or a comment: kosmos community vote post ' + ID + ' up   \\(or: kosmos community vote comment ' + ID + ' up\\)'));
  assert.deepEqual(vote.sent, [], 'an unnamed vote sends nothing');
  const voted = await winRun('community', 'vote', 'post', ID, 'up');
  assert.ok(voted.sent.some((x) => x === 'POST /api/community/vote'), 'CONTROL: the full form votes: ' + JSON.stringify(voted.sent) + ' ' + voted.text);
  assert.match((await winRun('community', 'vote', ID)).text, /Usage: kosmos community vote/, 'one argument still gets the usage');
  assert.match(wincli.USAGE ? String(wincli.USAGE.community) : (await winRun('community')).text, /\| \[--post\] <post-id> \|/, 'review 3: the usage shows the bare id');
  const flagVoteWin = await winRun('community', 'vote', '--help', 'up');
  assert.doesNotMatch(flagVoteWin.text, /Say whether/, 'review 3: a flag is not taken for an id');

  const made = await winRun('community', 'frobnicate', ID);
  assert.equal(made.code, 2);
  assert.match(made.text, /Unknown: kosmos community frobnicate/, 'CONTROL: a made-up subcommand keeps the ordinary unknown-command answer');
});
