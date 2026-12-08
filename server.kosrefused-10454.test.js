'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10454 review 3: the own-bounds push for a refused kosmos command, through server.js tellOwnBound itself. The
 * phone is told at most once a day per agent, the day survives a board restart, and a send that did not go out leaves
 * the push due.
 *
 *   node --test server.kosrefused-10454.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-10454kr-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
fs.writeFileSync(path.join(SANDBOX, 'panes.txt'), '');

const server = require('./server');

test.after(() => { fs.rmSync(SANDBOX, { recursive: true, force: true }); });

test('#10454 review 3: a refused-kosmos push goes once a day, survives a restart, and a failed send leaves it due', () => {
  const tell = server._tellOwnBoundForTest;
  const file = path.join(SANDBOX, 'kosrefused-pushes.json');
  const t = Date.parse('2026-12-08T05:00:00.000Z');
  const it = (sinceAt) => ({ cls: 'kosrefused', sinceAt, forMs: 60000, evidence: 'a permission rule refused its kosmos command' });
  let sends = 0;
  const went = () => { sends++; return true; };
  const failed = () => { sends++; return false; };
  // A send that did not go out (the needs-you cooldown, Kosmos+ not live) is not counted: the next minute tries again.
  let book = {};
  assert.equal(tell('ada-s', it(t), 'Ada', { happened: failed, now: t, kosrefusedFile: file, kosrefusedBook: book }), false);
  assert.equal(tell('ada-s', it(t), 'Ada', { happened: went, now: t + 60000, kosrefusedFile: file, kosrefusedBook: book }), true);
  assert.equal(sends, 2, 'the minute after a failed send tried again');
  // A sender that answers later that it did not arrive is not counted either.
  assert.equal(tell('bob-s', it(t), 'Bob', { happened: (ev) => { sends++; ev.onResult(false); return true; }, now: t, kosrefusedFile: file, kosrefusedBook: book }), true);
  assert.equal(tell('bob-s', it(t + 1), 'Bob', { happened: went, now: t + 120000, kosrefusedFile: file, kosrefusedBook: book }), true);
  assert.equal(sends, 4);
  // A new episode the same day (a flip) is held, not pushed; and a board restart (memory empty) still holds it.
  assert.equal(tell('ada-s', it(t + 3600000), 'Ada', { happened: went, now: t + 3600000, kosrefusedFile: file, kosrefusedBook: book }), true);
  book = {};
  assert.equal(tell('ada-s', it(t + 7200000), 'Ada', { happened: went, now: t + 7200000, kosrefusedFile: file, kosrefusedBook: book }), true);
  assert.equal(sends, 4, 'a second episode the same day was pushed');
  // A day after the push that went, it is due again.
  assert.equal(tell('ada-s', it(t + 86400000 + 60000), 'Ada', { happened: went, now: t + 86400000 + 60000, kosrefusedFile: file, kosrefusedBook: book }), true);
  assert.equal(sends, 5);
});

test('#10454 review 4: a real roster row reaches the sweep, the record and the project reason, which beats an older give-up', async () => {
  const fleet = require('./test-support/fleet');
  const kr = require('./engine/kosmosrefused');
  const ownbounds = require('./engine/ownbounds');
  const projects = require('./engine/projects');
  try {
    const card = fleet.install([fleet.agent('s-kr', { state: 'working' })]).card('s-kr');
    const shown = { ...card, name: 'Shown Name' };   // review 5: a board row's name is the SHOWN name, not the folder's
    const agents = kr.agentsOf([shown]);
    assert.deepEqual(agents.map((a) => a.key), [card.sessionName], 'the board row is read by its session name');
    assert.deepEqual(kr.agentsOf([{ ...card, name: '' }]).map((a) => a.name), [card.sessionName], 'review 6: a row with no name falls back to its session name');
    const dir = fs.mkdtempSync(path.join(SANDBOX, 'tx-'));
    const file = path.join(dir, 's.jsonl');
    fs.writeFileSync(file, '');
    const book = { swept: false, files: new Map(), agents: new Map() };
    const now = Date.parse('2026-12-08T06:00:00.000Z');
    const asked = [];
    const deps = { platform: 'darwin', book, transcriptDirsOf: (n) => { asked.push(n); return [dir]; }, transcriptsIn: async () => [file],
      stat: (f) => fs.promises.stat(f).then((st) => ({ size: st.size, mtimeMs: now })),
      note: (k, c, e) => ownbounds.note(k, c, e, now - ownbounds.GRACE_MS - 1000), recovered: (k, c) => ownbounds.recovered(k, c) };
    await kr.sweep({ agents, now, deps });
    // An older give-up stands beside it (the idle nudge stopped trying earlier).
    ownbounds.note(card.sessionName, 'nudge', 'x', now - 3600000);
    const t = '2026-12-08T05:59:30.000Z';
    fs.appendFileSync(file, JSON.stringify({ type: 'assistant', timestamp: t, message: { content: [{ type: 'tool_use', id: 'u1', name: 'Bash', input: { command: 'kosmos post fleet hi' } }] } }) + '\n'
      + JSON.stringify({ type: 'user', timestamp: t, message: { content: [{ type: 'tool_result', tool_use_id: 'u1', is_error: true, content: 'Permission to use Bash with command kosmos post fleet hi has been denied.' }] } }) + '\n');
    const out = await kr.sweep({ agents, now, deps });
    assert.deepEqual(out.refused, ['Shown Name']);
    assert.deepEqual([...new Set(asked)], [card.sessionName], 'the worker folder is asked for by session name, never the shown name');
    const ob = ownbounds.peek(card.sessionName, 'idle', now);   // idle: when an idle nudge's give-up stands
    assert.equal(ob.raised, true, 'the record was raised for the card');
    assert.equal(ob.items[0].cls, 'nudge', 'the older give-up is first');
    assert.equal(projects.needsYouReason({ ...card, present: true, tied: true, state: 'idle', ownBound: ob }), 'kos_refused', 'and the refusal still wins the words');
  } finally { fleet.restore(); }
});
