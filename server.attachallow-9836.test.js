'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9836: an agent can see its daily attachment allowance BEFORE a send (`kosmos attachments`, GET
 * /api/attachments/allowance), and a refusal says how much is left, when the file fits, and a way to hand it over
 * that the person can open from where they read Kosmos.
 *
 * The arms drive the real routes (POST /api/reply for the sends and refusals, the new GET for the allowance) on an
 * ENFORCING board, as server.reply-file-6726.test.js does. Records written by hand reach the ledger through a seed,
 * as at boot, and are removed after each arm.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-9836-')));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const { start, server, boardAuthState } = require('./server');
const fleet = require('./test-support/fleet');
const messages = require('./engine/messages');
const attachments = require('./engine/attachments');
const dmfiles = require('./engine/dmfiles');
const projects = require('./engine/projects');
const store = require('./engine/store');
const replyfile = require('./engine/replyfile');
const sendertoken = require('./engine/sendertoken');

const TOK = 'BOARDTOKEN_9836_0123456789abcdef';
const WHO = 'leo';
const MB = 1024 * 1024;
let LEO_TOKEN = '';
let MARA_TOKEN = '';
let base;
let FILES;
let PROJ;

test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  boardAuthState.on = true;
  boardAuthState.token = TOK;
  const leo = sendertoken.mint(WHO);
  const mara = sendertoken.mint('mara');
  assert.ok(leo.ok && mara.ok, JSON.stringify([leo, mara]));
  LEO_TOKEN = leo.token;
  MARA_TOKEN = mara.token;
  FILES = dmfiles.filesDir(WHO);
  assert.ok(FILES && FILES.startsWith(SANDBOX + path.sep), 'the Files folder must be inside the sandbox: ' + FILES);
  fs.mkdirSync(FILES, { recursive: true });
  PROJ = path.join(SANDBOX, 'proj');
  fs.mkdirSync(PROJ, { recursive: true });
  projects.readAll();
  projects.writeAll([{ id: 'proj-9836', name: 'Proj', folder: PROJ, agents: [WHO], createdAt: new Date().toISOString() }]);
});
test.after(() => { try { server.close(); } catch { /* closed */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

function withLeo(fn) {
  const board = fleet.install([fleet.agent('leo', { state: 'idle' }), fleet.agent('mara', { state: 'idle' })]);
  messages.setRunner((pane) => ({ ok: true, session: pane === '%9' ? 'mara-discord' : 'leo-discord' }));
  return Promise.resolve().then(() => fn(board)).finally(() => { messages.setRunner(null); board.restore(); });
}
function write(p, bytes) { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, bytes); return p; }
async function reply(body) {
  const res = await fetch(base + '/api/reply', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': LEO_TOKEN },
    body: JSON.stringify({ from_pane: '%3', ...body }),
  });
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* left {} */ }
  return { json, text };
}
/* The CLI sends both the board token and the agent's own token; `as` is text or json. */
async function allowance(headers, as = 'json') {
  const res = await fetch(base + '/api/attachments/allowance' + (as === 'text' ? '?as=text' : ''), { headers });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = null; }
  return { code: res.status, json, text };
}
const leoHeaders = () => ({ 'x-kosmos-board-token': TOK, 'x-kosmos-agent-token': LEO_TOKEN });
const agentStore = () => path.join(attachments.ROOT, 'agent', store.safeKey(WHO));
/* A record of an agent's attachment, written by hand (only record.json is counted), `ageMs` old. */
function fakeRecord(made, size, ageMs) {
  const id = crypto.randomBytes(12).toString('hex');
  const dir = path.join(agentStore(), id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'record.json'), JSON.stringify({ id, name: 'old.bin', type: 'application/octet-stream', size, kind: 'other', at: new Date(Date.now() - ageMs).toISOString(), scope: 'agent', owner: WHO, by: 'agent' }));
  made.push(dir);
}
function clearLeo() { fs.rmSync(agentStore(), { recursive: true, force: true }); replyfile.seed(); }

test('kosmos#9836: the clock words round UP to the minute and say tomorrow', () => {
  const now = new Date(2026, 11, 3, 16, 54, 0).getTime();
  assert.equal(replyfile.clockWords(new Date(2026, 11, 3, 17, 14, 30).getTime(), now), '17:15', 'a copy that frees at 17:14:30 is said 17:15, when it has freed');
  assert.equal(replyfile.clockWords(new Date(2026, 11, 3, 17, 14, 0).getTime(), now), '17:14', 'CONTROL: a time on the minute is that minute');
  assert.equal(replyfile.clockWords(new Date(2026, 11, 4, 8, 5, 0).getTime(), now), '08:05 tomorrow');
});

test('kosmos#9836: fitsAt is now when it fits, else the free time of the copy that makes room', () => {
  const now = 1000;
  const day = { used: 150 * MB, left: 50 * MB, limit: 200 * MB, now, frees: [{ at: 2000, size: 10 * MB }, { at: 3000, size: 40 * MB }, { at: 4000, size: 100 * MB }] };
  assert.equal(replyfile.fitsAt(day, 50 * MB), now, 'exactly what is left fits now');
  assert.equal(replyfile.fitsAt(day, 60 * MB), 2000, 'one copy freeing makes room');
  assert.equal(replyfile.fitsAt(day, 61 * MB), 3000, 'one byte more needs the second copy too');
});

test('kosmos#9836: an agent with nothing sent sees the whole allowance; after a send, left is 200 MB less what it sent', () => withLeo(async () => {
  clearLeo();
  const none = await allowance(leoHeaders(), 'text');
  assert.equal(none.code, 200, none.text);
  assert.match(none.text, /^Attachments in the last 24 hours: none\. You can attach up to 200 MB a day .* all of it is free now\./, 'CONTROL: no sends prints the full allowance');
  const src = write(path.join(FILES, 'one-mb.bin'), Buffer.alloc(MB, 7));
  const r = await reply({ text: 'here', file: src });
  assert.equal(r.json.kept, true, r.text);
  const j = await allowance(leoHeaders());
  assert.equal(j.code, 200, j.text);
  assert.equal(j.json.used, MB, 'the send of known size is what is used');
  assert.equal(j.json.left, replyfile.DAILY_BYTES - MB, 'left is the day less the send');
  assert.equal(j.json.frees.length, 1);
  const freesIn = Date.parse(j.json.frees[0].at) - Date.now();
  assert.ok(freesIn > 23.9 * 3600e3 && freesIn <= 24 * 3600e3, 'it frees 24 hours after it was sent: ' + j.json.frees[0].at);
  const t = await allowance(leoHeaders(), 'text');
  assert.match(t.text, /^Attachments in the last 24 hours: 1 MB used of 200 MB a day, 199 MB left\.\nIt frees at \d\d:\d\d( tomorrow)? \(this computer's time\)\.\n/);
  clearLeo();
}));

test('kosmos#9836: the refusal says what is left, the same number the command prints, and when this file fits', () => withLeo(async () => {
  clearLeo();
  const made = [];
  try {
    fakeRecord(made, 120 * MB, 60 * 60 * 1000);   // an hour ago: frees in 23 hours
    fakeRecord(made, 60 * MB, 2 * 60 * 60 * 1000);   // two hours ago: frees in 22 hours
    replyfile.seed();
    const j = await allowance(leoHeaders());
    assert.equal(j.json.used, 180 * MB);
    assert.equal(j.json.left, 20 * MB);
    const src = write(path.join(FILES, 'big.bin'), Buffer.alloc(30 * MB, 1));
    const r = await reply({ text: 'here', file: src });
    assert.equal(r.json.kept, false, 'DANGEROUS: past the day it was kept: ' + r.text);
    const because = String(r.json.because);
    assert.match(because, /up to 200 MB a day/);
    assert.ok(because.includes('so ' + attachments.sizeWords(j.json.left) + ' is left and this file is 30 MB'), 'the refusal\'s "left" is not the command\'s: ' + because);
    /* 30 MB needs the 60 MB copy (two hours old) to age out first: it fits at that copy's free time. */
    const fits = replyfile.clockWords(Date.parse(j.json.frees[0].at), Date.now());
    assert.equal(j.json.frees[0].size, 60 * MB, 'CONTROL: the oldest copy is the 60 MB one');
    assert.ok(because.includes('It fits from ' + fits + ' '), 'the fit time is not the 60 MB copy\'s free time (' + fits + '): ' + because);
    assert.match(because, /kosmos attachments shows the day/);
  } finally {
    for (const d of made) fs.rmSync(d, { recursive: true, force: true });
    clearLeo();
  }
}));

test('kosmos#9836: the refusal names a hand-over the person can open, or says plainly there is none', () => withLeo(async () => {
  clearLeo();
  const made = [];
  try {
    fakeRecord(made, replyfile.DAILY_BYTES - 50, 60 * 60 * 1000);
    replyfile.seed();
    const say = async (p) => { const r = await reply({ text: 'x', file: write(p, 'x'.repeat(100)) }); assert.equal(r.json.kept, false, r.text); return String(r.json.because); };
    assert.match(await say(path.join(FILES, 'in-files.txt')), /it is in your Files folder, which they can open from Files on your page in Kosmos wherever they read it, so tell them its name \(a long list shows the newest first; if they cannot find it, send it once it fits\)$/);
    assert.match(await say(path.join(PROJ, 'cuts', 'shallow.txt')), /it is in a project folder whose page lists it, which they can open in Kosmos wherever they read it, so tell them the project and the file's name \(a long list shows the newest first; if they cannot find it, save a copy in your Files folder\)$/);
    /* A project's page lists three folders deep (projects.LIST_MAX_DEPTH): a file four deep is attachable but not listed. */
    const deep = await say(path.join(PROJ, 'a', 'b', 'c', 'd', 'deep.txt'));
    assert.match(deep, /where it is now, Kosmos does not list it for them, so its path would not help them\. Save a copy directly in your Files folder and tell them its name$/);
    assert.doesNotMatch(deep, /whose page lists it/, 'DANGEROUS: a file the page does not list was said to be listed');
    /* A dot-name in Files attaches (allowedRoot takes Files' top level) but the list never shows it: a copy under the
       same name would not be listed either, so the words ask for another name. */
    const dot = await say(path.join(FILES, '.hidden-notes.txt'));
    assert.match(dot, /its name keeps it off the list Kosmos shows them, wherever it is saved\. Save a copy in your Files folder under a plain name/);
    assert.doesNotMatch(dot, /it is in your Files folder, which they can open/, 'DANGEROUS: a file the list hides was said to be openable from Files');
  } finally {
    for (const d of made) fs.rmSync(d, { recursive: true, force: true });
    clearLeo();
  }
}));

test('kosmos#9836: an agent reads only its own allowance; nobody, a dead token, another site and a remote session are told why', () => withLeo(async () => {
  clearLeo();
  const src = write(path.join(FILES, 'mine.bin'), Buffer.alloc(MB, 3));
  assert.equal((await reply({ text: 'x', file: src })).json.kept, true);
  const mara = await allowance({ 'x-kosmos-board-token': TOK, 'x-kosmos-agent-token': MARA_TOKEN });
  assert.equal(mara.code, 200, mara.text);
  assert.equal(mara.json.used, 0, 'DANGEROUS: another agent\'s sends were counted as this one\'s');
  const leo = await allowance(leoHeaders());
  assert.equal(leo.json.used, MB, 'CONTROL: the sender itself sees the send');
  const cases = [
    ['the board token alone', { 'x-kosmos-board-token': TOK }, /only an agent Kosmos started, with its own agent token/],
    ['a token of nobody', { 'x-kosmos-board-token': TOK, 'x-kosmos-agent-token': 'f'.repeat(64) }, /could not tell which agent this token belongs to/],
    ['another site', { ...leoHeaders(), origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' }, /./],
    ['a remote session', { ...leoHeaders(), 'x-forwarded-for': '203.0.113.9', 'x-forwarded-host': 'abc.kosmosplus.com', 'x-forwarded-proto': 'https' }, /only by an agent running on this computer/],
  ];
  for (const [why, headers, words] of cases) {
    const r = await allowance(headers, 'text');
    assert.equal(r.code >= 400, true, why + ' was answered: ' + r.text);
    assert.doesNotMatch(r.text, /used of 200 MB/, why + ' was shown the allowance');
    assert.match(r.text, words, why + ': ' + r.text);
  }
  clearLeo();
}));

/* Challenge iteration 3: a room post's attach (scope project, onlyProject) is refused past the day with the same words,
   through POST /api/post. */
test('kosmos#9836: a room post past the allowance is refused with the left, the fit time and the hand-over', () => withLeo(async () => {
  clearLeo();
  const made = [];
  try {
    fakeRecord(made, replyfile.DAILY_BYTES - 50, 60 * 60 * 1000);
    replyfile.seed();
    const src = write(path.join(PROJ, 'notes', 'room.txt'), 'x'.repeat(100));
    const res = await fetch(base + '/api/post', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': LEO_TOKEN },
      body: JSON.stringify({ from_pane: '%3', new_post: true, project: 'proj-9836', text: 'x', file: src }),
    });
    const text = await res.text();
    const j = JSON.parse(text);
    assert.equal(j.delivery && j.delivery.state, 'could_not', 'DANGEROUS: past the day it was posted: ' + text);
    const because = String(j.delivery.because);
    assert.match(because, /up to 200 MB a day, so 50 bytes is left and this file is 100 bytes\. It fits from \d\d:\d\d/);
    assert.match(because, /it is in a project folder whose page lists it/);
  } finally {
    for (const d of made) fs.rmSync(d, { recursive: true, force: true });
    clearLeo();
  }
}));

/* Challenge (rebase) iteration 1: when the rounded sizes read the same, the refusal says the file is just over. */
test('kosmos#9836: a file just over what is left is said to be just over, not the same size', () => {
  const MB = 1024 * 1024;
  const now = Date.now();
  const day = { used: replyfile.DAILY_BYTES - 20 * MB, left: 20 * MB, limit: replyfile.DAILY_BYTES, frees: [{ at: now + 3600000, size: 30 * MB }], now };
  const said = replyfile.overWordsForTests(day, 20 * MB + 1024, null, '/nowhere/x.bin');
  assert.match(said, /so 20 MB is left and this file is just over that\. It fits from/);
  assert.doesNotMatch(said, /this file is 20 MB/, 'DANGEROUS: the refusal reads as if the file fits');
  const plain = replyfile.overWordsForTests(day, 25 * MB, null, '/nowhere/x.bin');
  assert.match(plain, /so 20 MB is left and this file is 25 MB\. It fits from/, 'CONTROL: a clearly larger file is named by size');
});
