'use strict';
/**
 * kosmos#5080 item 4: `kosmos language`, the language agents write to the person in and where Automatic read it
 * (GET /api/agent-language, its automatic.via), on both CLIs and from the one copy of the words, engine/languageline.js.
 * An agent no longer reads the board's route and the page's code to tell a real read from the fallback.
 *
 * Mac harness as cli.accounts-5359.test.js: an in-process stub answering the CLI's own health check with a page
 * containing "Kosmos", and ASYNC child processes. The Windows CLI is driven through main() with its seams.
 *   node --test cli.language-5080.test.js
 */
require('./test-support/tmpscope');   // #4273: first, so every temp dir this file makes is contained and removed
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { scaleBudget } = require('./test-support/eventually');   // #5727 Group C: scale the CLI kill budget by host load (floor 1 so CI is byte-identical)
/* #4796: the CLI reads the board token from the data root. A fresh one here, so the live board's token never
   travels to this test's stub board. */
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-cli-language-5080-'));
process.on('exit', () => { try { fs.rmSync(DATA, { recursive: true, force: true }); } catch { /* best effort */ } });
// The CLI reads board.token from store.ROOT under this data root; ask store where that is rather than assume it.
process.env.AGENT_WORKFORCE_DATA = DATA;
const ROOT = require('./engine/store').ROOT;
fs.mkdirSync(ROOT, { recursive: true });
fs.writeFileSync(path.join(ROOT, 'board.token'), 'board-tok-5080\n', { mode: 0o600 });

const CLI = path.join(__dirname, 'install', 'kosmos');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');   // kosmos#8378

function withStub(answers, fn) {
  const seen = [];
  const server = http.createServer((req, res) => {
    req.on('data', () => {});
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers });
      const a = answers[req.method + ' ' + req.url];
      if (a && typeof a.raw === 'string') { res.writeHead(a.status || 200, { 'content-type': 'text/html' }); return res.end(a.raw); }
      if (a) { res.writeHead(a.status || 200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(a.json)); }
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

function cli(port, args, extraEnv = {}) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, AGENT_WORKFORCE_DATA: DATA, KOSMOS_PORT: String(port), ...extraEnv };
    delete env.KOSMOS_AGENT_TOKEN;
    const child = spawn(CLI, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    const killMs = scaleBudget(20000);
    const t = setTimeout(() => child.kill('SIGKILL'), killMs);
    child.on('close', (code, sig) => {
      clearTimeout(t);
      const r = { code, out };
      /* #3628: a killed CLI has no exit code; it must fail the test, never read as one. */
      if (typeof r.code !== 'number') { reject(new Error('the CLI gave no exit code (' + sig + '): killed by the ' + killMs + 'ms kill budget (#5727 scales it by host load). ' + out)); return; }
      resolve(r);
    });
  });
}

const { answer } = require('./engine/languageline');
const wincli = require('./tools/windows/kosmos-cli');
const OPTIONS = [{ tag: 'en', name: 'English' }, { tag: 'es-419', name: 'Spanish (Latin America)' }, { tag: 'pt-BR', name: 'Portuguese (Brazil)' }];
const body = (choice, automatic, ok = true, saved = true) => ({ choice, ok, saved: ok && saved, options: OPTIONS, automatic });

test('#5080 item 4: the words say the language, whether it was chosen or read, and from where', () => {
  assert.deepEqual(answer(200, body('auto', { tag: 'en-US', name: 'English', sure: true, via: 'windows-languages' })).lines,
    ['Settings has Automatic, which reads English from this computer\'s language list (Windows). A new agent writes to you in it at once; running agents are told it when Kosmos starts.']);
  assert.deepEqual(answer(200, body('auto', { tag: 'es-MX', name: 'Spanish', sure: true, via: 'mac-languages' })).lines,
    ['Settings has Automatic, which reads Spanish from this computer\'s language list (macOS). A new agent writes to you in it at once; running agents are told it when Kosmos starts.']);
  // The fallback is never said as the agents' language: a read that is not sure changes nothing (personlanguage.read).
  const fb = answer(200, body('auto', { tag: 'en-US', name: 'English', sure: false, via: 'fallback' })).lines.join('\n');
  assert.match(fb, /^Automatic could not be sure of this computer's language \(it found English in this computer's region or locale setting, a fallback\), so it changes nothing, except that a language an earlier choice in Settings gave an agent is taken out, and that agent writes in English\.$/);
  assert.doesNotMatch(fb, /Agents write to you in/, 'a fallback was said as the agents\' language');
  // No choice ever saved: tellAgent takes nothing out, so nothing is said to be taken out.
  assert.match(answer(200, body('auto', { tag: 'en-US', name: 'English', sure: false, via: 'fallback' }, true, false)).lines[0],
    /a fallback\), so nothing changes: each agent keeps the language it has, and a new agent writes in English\.$/);
  assert.deepEqual(answer(200, body('pt-BR', { tag: 'en-US', name: 'English', sure: true, via: 'mac-languages' })).lines,
    ['Agents write to you in Portuguese (Brazil), chosen in Settings.', 'Automatic would be English, from this computer\'s language list (macOS).']);
  assert.match(answer(200, body(null, null, false)).lines[0], /could not be read, so nothing changes/);
  // The override comes before the choice (personlanguage.read), so a chosen language is not said to be the agents'.
  for (const [choice, ok] of [['auto', true], ['pt-BR', true], [null, false]]) {
    assert.deepEqual(answer(200, body(choice, { tag: 'es', name: 'Spanish', sure: true, via: 'override' }, ok)).lines,
      ['Agents write to you in Spanish, set by the AGENT_WORKFORCE_PERSON_LOCALE environment variable on this board, which comes before the choice in Settings.'], choice);
  }
  assert.match(answer(200, body('auto', { tag: 'en', name: 'English', sure: true, via: 'something-new' })).lines[0], /from a source Kosmos did not name\. A new agent/, 'an unknown source was printed raw');
  assert.match(answer(200, body('auto', { tag: 'en', name: 'Eng\nlish', sure: true, via: 'mac-languages' })).lines[0], /^Settings has Automatic, which reads Eng lish from/, 'board text printed as an extra line');
  assert.equal(answer(500, { error: 'no' }).fail, 'Kosmos could not read the agents\' language just now: no. Try again in a minute.');
  assert.equal(answer(403, { error: 'that needs the board token' }).fail, 'Kosmos refused that request: that needs the board token.');
  assert.equal(answer(403, {}).fail, 'Kosmos could not read the agents\' language just now. Try again in a minute.', 'a 4xx with no reason was called a refusal');
  assert.equal(answer(200, { choice: 'auto' }).fail, 'Kosmos gave an answer we could not read about the agents\' language.');
});

test('#5080 item 4: personlanguage.read says which source answered, on every path', () => {
  const pl = require('./engine/personlanguage');
  const AUTO = { choice: 'auto', ok: true };
  const REG = (v) => 'HKEY_CURRENT_USER\\Control Panel\\International\\User Profile\r\n    Languages    REG_MULTI_SZ    ' + v + '\r\n';
  assert.equal(pl.read({ env: {}, platform: 'win32', choice: AUTO, run: () => REG('es-MX'), intl: 'fr-FR' }).via, 'windows-languages');
  assert.equal(pl.read({ env: {}, platform: 'win32', choice: AUTO, run: () => { throw new Error('x'); }, intl: 'fr-FR' }).via, 'fallback');
  assert.equal(pl.read({ env: {}, platform: 'linux', choice: AUTO, intl: 'fr-FR' }).via, 'fallback');
  assert.equal(pl.read({ env: {}, platform: 'linux', choice: { choice: 'pt-BR', ok: true } }).via, 'settings');
  assert.equal(pl.read({ env: {}, platform: 'linux', choice: { choice: null, ok: false } }).via, 'settings');
  assert.equal(pl.read({ env: { AGENT_WORKFORCE_PERSON_LOCALE: 'es' }, platform: 'linux' }).via, 'override');
});

const ROUTE = body('auto', { tag: 'en-US', name: 'English', sure: true, via: 'windows-languages' });

test('#5080 item 4: kosmos language (Mac CLI) reads /api/agent-language with the board token and prints the words', { skip: SKIP_POSIX_SHELL }, () => withStub({ 'GET /api/agent-language': { json: ROUTE } }, async (port, seen) => {
  const r = await cli(port, ['language']);
  assert.equal(r.code, 0, r.out);
  assert.equal(r.out.trim(), answer(200, ROUTE).lines.join('\n'), 'the Mac CLI did not print the shared words');
  const q = seen.find((x) => x.url === '/api/agent-language');
  assert.ok(q, 'CONTROL: the route was not asked');
  assert.equal(q.headers['x-kosmos-board-token'], 'board-tok-5080', 'the board token did not reach the route');
  assert.equal(q.method, 'GET');
}));

test('#5080 item 4: kosmos language (Mac CLI) fails with the board\'s reason, and --help reads nothing', { skip: SKIP_POSIX_SHELL }, async () => {
  await withStub({ 'GET /api/agent-language': { status: 500, json: { error: 'that setting could not be read' } } }, async (port) => {
    const r = await cli(port, ['language']);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /Kosmos could not read the agents' language just now: that setting could not be read\. Try again in a minute\./);
  });
  await withStub({}, async (port, seen) => {
    const r = await cli(port, ['language', '--help']);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /^Usage: kosmos language /m);
    assert.ok(!seen.some((x) => x.url === '/api/agent-language'), '--help read the board');
  });
});

function winHarness(answerFor) {
  const sent = [];
  const lines = { out: [], err: [] };
  const io = {
    env: { KOSMOS_RETRY_PAUSE_MS: '0' },
    url: 'http://127.0.0.1:16180',
    out: (s) => lines.out.push(s),
    err: (s) => lines.err.push(s),
    readStdin: async () => ({ text: '', ended: true }),
    hook: { agentToken: () => 'agent-tok', readBoardToken: () => 'board-tok', resolveUrl: () => 'http://127.0.0.1:16180' },
    fetch: async (u, init) => {
      sent.push({ url: u, method: init.method, headers: init.headers });
      const [status, json] = answerFor(u);
      return { status, text: async () => JSON.stringify(json) };
    },
  };
  return { io, sent, lines };
}

test('#5080 item 4: kosmos language (Windows CLI) prints the same words, with the board token only', async () => {
  const h = winHarness(() => [200, ROUTE]);
  assert.equal(await wincli.main(['language'], h.io), 0, h.lines.err.join('\n'));
  assert.equal(h.sent.length, 1);
  assert.match(h.sent[0].url, /\/api\/agent-language$/);
  assert.equal(h.sent[0].headers['x-kosmos-board-token'], 'board-tok');
  assert.ok(!('x-kosmos-agent-token' in h.sent[0].headers), 'the agent token was sent to a board-token route');
  assert.deepEqual(h.lines.out, answer(200, ROUTE).lines);
  const help = winHarness(() => [200, ROUTE]);
  assert.equal(await wincli.main(['language', '--help'], help.io), 0);
  assert.match(help.lines.out.concat(help.lines.err).join('\n'), /^Usage: kosmos language /m);
  assert.equal(help.sent.length, 0, '--help read the board');
  const bad = winHarness(() => [500, { error: 'that setting could not be read' }]);
  assert.equal(await wincli.main(['language'], bad.io), 1);
  assert.match(bad.lines.err.join('\n'), /Kosmos could not read the agents' language just now: that setting could not be read\./);
});
