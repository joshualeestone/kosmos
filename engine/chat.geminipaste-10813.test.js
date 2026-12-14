'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10813: a text of about 1,900 characters or more stood in a Gemini agent's box unsent, and the board said it was
   delivered: Gemini CLI 0.61.0 took it key by key, slower the longer it got, and the Enter that arrived meanwhile became
   a line break. Marked as a paste it takes the same text at once. These tests hold who gets the marks and, through a tmux
   of this file's own, what reaches the program. What Gemini does with them was measured on the real one (the card). */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-geminipaste-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'kosmos-projects');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
const test = require('node:test');
const assert = require('node:assert/strict');
const chat = require('./chat');
const fleet = require('../test-support/fleet');
const { eventually } = require('../test-support/eventually');
const { killServerAt } = require('../test-support/tmux-kill');
const SKIP = require('../test-support/skip-on-win32').skipOnWin32('it asks a real tmux server of its own, and Kosmos runs no tmux on Windows');
const { pasteWire, pasteWireAsync, chunkMarked } = chat._pasteForTest;
const TMUX_BIN = process.env.AGENT_WORKFORCE_TMUX_BIN || 'tmux';
test.after(() => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

const LONG = Array.from({ length: 45 }, (_, i) => `word${i + 1} is a longer part of this message`).join(', ') + ' END';
const CODEX_IDLE = '\u203a Ask Codex to do anything\n\n  gpt-5.4 default \u00b7 ~/proj\n';
const done = (out) => ({ ran: true, spawnFailed: false, status: 0, out: out || '', err: '' });

/* Every paste-buffer call of one delivery to an idle agent on this provider. */
function pastes(runner, text) {
  const calls = [];
  const board = fleet.install([fleet.agent('gembot', { state: 'idle', runner, command: runner === 'claude' ? '2.1.300' : 'node', ...(runner === 'codex' ? { screen: CODEX_IDLE } : {}) })]);
  try {
    chat.setRunner((argv) => {
      if (argv[0] === 'display-message') return done((runner === 'claude' ? '2.1.300' : 'node') + '\t\t0\n');   // the engine's own VERIFY_FORMAT
      if (argv[0] === 'paste-buffer') calls.push(argv);
      if (argv[0] === 'capture-pane' && runner === 'codex') return done(CODEX_IDLE);
      return done();
    });
    chat.setPauser(() => {});
    chat.setDryRun(false);
    const verdict = chat.deliver('gembot', text, board.agents);
    return { calls, verdict };
  } finally { chat.resetForTests(); board.restore(); }
}

test('#10813: a Gemini agent gets a long text marked as a paste, every piece of it', () => {
  const { calls, verdict } = pastes('gemini', LONG);
  assert.ok(calls.length >= 7, 'the text did not go in pieces: ' + calls.length + ' ' + JSON.stringify(verdict));
  assert.deepEqual(calls.filter((c) => !c.includes('-p')), [], 'a piece went without the marks');
  assert.equal(verdict.state, chat.DELIVERY.PLACED);
});

/* kosmos#11042: Claude Code gets the marks too now (engine/chat.claudepaste-11042.test.js); Codex still gets none. */
test('#10813: a line of one piece goes to Gemini as before, and Codex gets no marks at all', () => {
  const short = pastes('gemini', 'please read the two files');
  assert.equal(short.calls.length, 1);
  assert.equal(short.calls[0].includes('-p'), false);
  for (const runner of ['codex']) {
    const { calls, verdict } = pastes(runner, LONG);
    assert.ok(calls.length >= 7, runner + ': the text did not go in pieces: ' + JSON.stringify(verdict));
    assert.equal(calls.some((c) => c.includes('-p')), false, runner + ' was sent marks it was never measured with');
  }
});

test('#10813: the paste off the board\'s thread, the one a person\'s message takes, marks and cuts as the other does', async () => {
  const run = async (paste) => {
    const calls = [];
    chat.setRunner((argv) => { calls.push(argv.map((a) => String(a).replace(/kosmos-msg-[\d-]+/, 'BUF'))); return done(); });
    try { const r = paste('=gembot-discord:0.0', LONG, true); await r; } finally { chat.resetForTests(); }
    return calls;
  };
  const off = await run(pasteWireAsync);
  assert.ok(off.filter((c) => c[0] === 'paste-buffer').length >= 7);
  assert.deepEqual(off.filter((c) => c[0] === 'paste-buffer' && !c.includes('-p')), []);
  assert.deepEqual(off, await run(pasteWire));
});

/* Gemini's own rule (0.61.0, parsePastedPaths), with the files that exist given by hand: a marked piece in which every word
   is a file becomes "@file", which Gemini then reads in or asks about. */
function rewrites(piece, files) {
  const words = []; let cur = ''; let mode = '';
  for (let i = 0; i < piece.length; i += 1) {
    const c = piece[i];
    if (mode) { if (c === mode) mode = ''; else cur += c; } else if (c === ' ') { if (cur) words.push(cur); cur = ''; } else if (c === '"' || c === "'") mode = c; else if (c === '\\') { i += 1; cur += piece[i] || ''; } else cur += c;
  }
  if (cur) words.push(cur);
  const file = (w) => /^([/~.]|[a-zA-Z]:|\\\\)/.test(w) && files.has(w);
  return file(piece.trim()) || (words.length > 0 && words.every(file));
}
test('#10813: no marked piece is a list of files and nothing else, so Gemini rewrites none, and every text comes back whole', () => {
  const files = Array.from({ length: 30 }, (_, i) => ['/Users/sam/Kosmos/Projects/Bakery/price-list-' + i + '.md', './notes/day ' + i + '.txt', 'C:/shop/' + i + '.csv', '~/r' + i][i % 4]);
  const known = new Set(files);
  const list = files.map((f) => (/ /.test(f) ? (f.length % 2 ? '"' + f + '"' : f.replace(/ /g, '\\ ')) : f)).join(' ');
  const texts = ['please review these files: ' + list, list, list + ' please', ...Array.from({ length: 260 }, (_, n) => 'a'.repeat(n + 1) + ' ' + list), '\u6587\u4ef6\uff1a' + list + '\u5b8c'.repeat(200), '/'.repeat(600), '. '.repeat(300).trim()];
  let plain = 0;
  for (const text of texts) {
    const pieces = chunkMarked(text, chat.PASTE_CHUNK_BYTES);
    assert.equal(pieces.join(''), text);
    assert.ok(pieces.every((p) => Buffer.byteLength(p) > 0 && Buffer.byteLength(p) <= chat.PASTE_CHUNK_BYTES), 'a piece is empty or too long');
    assert.deepEqual(pieces.filter((p) => rewrites(p, known)), [], text.slice(0, 60));
    plain += chat.chunkUtf8(text, chat.PASTE_CHUNK_BYTES).filter((p) => rewrites(p, known)).length;
  }
  assert.ok(plain > 50, 'CONTROL: the plain cuts do leave such pieces: ' + plain);
  assert.deepEqual(chunkMarked(LONG, chat.PASTE_CHUNK_BYTES), chat.chunkUtf8(LONG, chat.PASTE_CHUNK_BYTES), 'ordinary words are cut where they always were');
});

test('#10813: through a real tmux the marks go round each piece, the text arrives whole, and a program that asked for none gets none', { skip: SKIP }, async (t) => {
  const dir = fs.mkdtempSync(path.join('/tmp', 'kgem-'));   // short: a socket path has a length limit
  const sock = path.join(dir, 's');
  const env = { ...process.env, LANG: 'en_US.UTF-8', LC_ALL: 'en_US.UTF-8' };
  delete env.TMUX; delete env.TMUX_TMPDIR; delete env.TMUX_PANE;
  const tmux = (...args) => execFileSync(TMUX_BIN, ['-S', sock, ...args], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => { chat.resetForTests(); killServerAt(TMUX_BIN, sock, { env, stdio: 'ignore' }); fs.rmSync(dir, { recursive: true, force: true }); });
  /* A program that writes down each byte it is sent; with `asks`, it first asks for the marks, as Gemini does. */
  const prog = path.join(dir, 'prog.js');
  fs.writeFileSync(prog, `const fs = require('node:fs'); const [, , out, asks] = process.argv;
process.stdin.setRawMode(true); process.stdin.on('data', (d) => fs.appendFileSync(out, d));
if (asks === 'asks') process.stdout.write('\\x1b[?2004h'); setTimeout(() => fs.writeFileSync(out + '.ready', ''), 300); setTimeout(() => process.exit(0), 60000);\n`);
  const got = {};
  for (const [name, asks] of [['asks', true], ['plain', false]]) {
    const out = path.join(dir, name + '.bytes');
    tmux('-f', '/dev/null', 'new-session', '-d', '-s', name, '-x', '80', '-y', '24', `'${process.execPath}' '${prog}' '${out}' ${name}`);
    await eventually(() => fs.existsSync(out + '.ready'), (v) => v, { timeoutMs: 15000, stepMs: 50, describe: () => 'the program to start' });
    chat.setRunner((argv) => { try { return done(tmux(...argv)); } catch (e) { return { ...done(), status: 1, err: String(e.message) }; } });
    const r = pasteWire(name + ':0.0', LONG, true);
    assert.equal(r.status, 0, r.err);
    got[name] = await eventually(() => { try { return fs.readFileSync(out, 'utf8'); } catch { return ''; } }, (v) => v.replace(/\x1b\[20[01]~/g, '').length >= LONG.length && (!asks || v.endsWith('\x1b[201~')),
      { timeoutMs: 15000, stepMs: 50, describe: (v) => 'the whole text, so far ' + String(v || '').length });
  }
  const pieces = got.asks.split('\x1b[200~').slice(1);
  assert.ok(pieces.length >= 7 && pieces.every((p) => p.endsWith('\x1b[201~')), 'a piece was not between its own marks');
  assert.equal(got.asks.replace(/\x1b\[20[01]~/g, ''), LONG);
  assert.equal(got.plain, LONG, 'a program that did not ask for the marks was sent something else than the text');
});
