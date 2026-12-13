'use strict';
require('./test-support/tmpscope');   // this file's temp dirs are removed when it exits (#4273)

/**
 * kosmos#11014 (the third condition of the 2026-12-11 backup ruling on #7404): a restored chat never offers to open a
 * file that is not there. Through the REAL direct-message thread route: a file this agent's chat still holds comes back
 * unchanged (CONTROL), one whose record came back without it (as a restore leaves a file the backup refused) is marked
 * `gone: 'backup'`, one with neither is `gone: 'removed'`. The page's card (pjAttachmentCard) and the iPhone's
 * (Board.Attachment.gone) read the mark; a room's post has had it since kosmos#10780.
 *
 *   node --test server.dm-file-gone-11014.test.js
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-dmgone-11014-')));
const mk = (n) => { const d = path.join(SANDBOX, n); fs.mkdirSync(d, { recursive: true }); return d; };
process.env.AGENT_WORKFORCE_HOME = mk('home');
process.env.AGENT_WORKFORCE_DATA = mk('data');
process.env.AGENT_WORKFORCE_WORKERS = mk('workers');
process.env.AGENT_WORKFORCE_PROJECTS = mk('projects');
process.env.AGENT_WORKFORCE_LAUNCH = mk('launch');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('./engine/store');
const chat = require('./engine/chat');
const attachments = require('./engine/attachments');
const fleet = require('./test-support/fleet');
const { start, server } = require('./server');
const { assertSandboxedDataRoot } = require('./test-support/data-root-sandbox');

const NAME = 'agy11014';
assertSandboxedDataRoot(SANDBOX, [store.ROOT, chat.threadFile(chat.DIRECT, NAME), attachments.ROOT]);

let base;
test.before(async () => { await start(0); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => { try { server.closeAllConnections(); server.close(); } catch { /* best effort */ } });

const saved = (name) => attachments.read(attachments.save('agent', NAME, { name, type: 'application/octet-stream', bytes: Buffer.from('hello'), by: 'person' }).id);

test('kosmos#11014: the DM thread marks a file the chat no longer holds; a held file comes back unchanged (CONTROL)', async () => {
  const board = fleet.install([fleet.agent(NAME, { state: 'idle' })]);
  try {
    const kept = saved('ledger.docx');
    const lost = saved('report.pdf');
    assert.equal(typeof attachments.rowField(lost).preview, 'string', 'a held PDF has a preview, so the null below is the mark at work');
    const removed = saved('notes.pdf');
    chat.appendMessage(chat.DIRECT, NAME, { text: 'three files', at: new Date().toISOString(), ...attachments.rowFields([lost, kept, removed]) });
    fs.unlinkSync(lost.file);   // as a restore leaves it: record.json backed up, the file refused
    fs.rmSync(path.dirname(removed.file), { recursive: true, force: true });
    const res = await fetch(`${base}/api/agent/${NAME}/thread`);
    assert.equal(res.status, 200);
    const body = await res.json();
    const row = (body.messages || []).find((m) => m && m.text === 'three files');
    assert.ok(row, 'the row is served');
    const byName = Object.fromEntries(row.attachments.map((a) => [a.name, a]));
    assert.equal(byName['ledger.docx'].gone, undefined, 'CONTROL: a held file is not marked');
    assert.equal(byName['report.pdf'].gone, 'backup');
    assert.equal(byName['report.pdf'].preview, null);
    assert.equal(byName['notes.pdf'].gone, 'removed');
    assert.equal(row.attachment.gone, 'backup', 'the single field older rows read (the first file) is marked too');
  } finally { board.restore(); }
});

test('kosmos#11014: withPresence looks in the agent store only for scope agent; the room call (no scope) is the project store as before', () => {
  const held = attachments.rowField(saved('plan.docx'));
  assert.equal(attachments.withPresence(held, NAME, 'agent').gone, undefined, 'held in this agent\'s store');
  assert.equal(attachments.withPresence(held, NAME).gone, 'removed', 'CONTROL: the project store of that name has no such file');
  assert.equal(attachments.withPresence(held, 'someone-else', 'agent').gone, 'removed', 'another agent\'s store is not this chat\'s');
});

test('kosmos#11014: an agent\'s conversation inside a project marks a file the project no longer holds; a held one is unchanged (CONTROL)', async () => {
  const projects = require('./engine/projects');
  const board = fleet.install([fleet.agent(NAME, { state: 'idle' })]);
  try {
    const project = projects.create({ name: 'Gone files 11014', agents: [NAME], description: 'A briefed test project.', done: 'The test says so.' });
    const id = project.id;
    const save = (name) => attachments.read(attachments.save('project', id, { name, type: 'application/octet-stream', bytes: Buffer.from('hello'), by: 'person' }).id);
    const held = save('brief.docx');
    const lost = save('budget.xlsx');
    chat.appendMessage(id, NAME, { text: 'two project files', at: new Date().toISOString(), ...attachments.rowFields([held, lost]) }, project.createdAt);
    fs.unlinkSync(lost.file);
    const res = await fetch(`${base}/api/project/${id}/thread/${NAME}`);
    assert.equal(res.status, 200);
    const row = ((await res.json()).messages || []).find((m) => m && m.text === 'two project files');
    assert.ok(row, 'the row is served');
    const byName = Object.fromEntries(row.attachments.map((a) => [a.name, a]));
    assert.equal(byName['brief.docx'].gone, undefined, 'CONTROL: a held file is not marked');
    assert.equal(byName['budget.xlsx'].gone, 'backup');
  } finally { board.restore(); }
});

test('kosmos#11014: kosmos inbox names a file the chat no longer holds as gone; a held file is named plainly (CONTROL)', async () => {
  const { boardAuthState } = require('./server');
  const sendertoken = require('./engine/sendertoken');
  const was = boardAuthState.on;
  boardAuthState.on = false;
  const board = fleet.install([fleet.agent(NAME, { state: 'idle' })]);
  try {
    const kept = saved('budget.xlsx');
    const lost = saved('minutes.pdf');
    const removed = saved('draft.txt');
    chat.appendMessage(chat.DIRECT, NAME, { text: 'inbox three', at: new Date().toISOString(), ...attachments.rowFields([lost, kept, removed]) });
    fs.unlinkSync(lost.file);
    fs.rmSync(path.dirname(removed.file), { recursive: true, force: true });
    const tok = sendertoken.mint(NAME).token;
    try {
      const res = await fetch(`${base}/api/inbox?as=text&limit=20`, { headers: { 'x-kosmos-agent-token': tok } });
      const text = await res.text();
      assert.equal(res.status, 200, text);
      assert.match(text, /\[attached: minutes\.pdf \(not in the backup\); budget\.xlsx; draft\.txt \(no longer here\)\]/, text);
    } finally { sendertoken.revoke(NAME); }
  } finally { board.restore(); boardAuthState.on = was; }
});
