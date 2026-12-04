'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/* kosmos#9943 review 4: the digest's room section through the REAL reader (engine/messages.js record()), on a log in a
   sandboxed data folder, so the rows it counts are the ones record() actually hands out, not hand-built ones. */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-dayrooms-9943-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.on('exit', () => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('./store');
const day = require('./feedbackday');

const quiet = { readNotesFile: () => '', readThread: () => [], listTaskFiles: () => [], readTask: () => [], isGuide: () => false, replyChannel: () => null };

test('#9943: the default reader counts what record() hands out, and leaves out what it drops', () => {
  assert.ok(store.ROOT.startsWith(SANDBOX), 'the log is the sandbox\'s, never a live store: ' + store.ROOT);
  const today = require('./feedback').today();
  const [y, mo, d] = today.split('-').map(Number);
  const at = (h) => new Date(y, mo - 1, d, h, 0).toISOString();
  const rows = [
    { kind: 'post', id: 'm1', project: 'fleet', from: 'Dana', to: ['Eli'], text: 'SECRET-TEXT', outcomes: {}, at: at(9) },
    { kind: 'post', id: 'm2', project: 'fleet', from: 'Dana', to: [], text: 'x', at: at(9) },   // no outcomes: record() drops it
    { kind: 'post', id: 'm3', project: 'fleet', from: 'Dana', to: [], text: 'gone', outcomes: {}, at: at(10) },
    { kind: 'post-deleted', project: 'fleet', of: 'm3', operator: true, at: at(11) },
    { kind: 'message', id: 'k1', from: 'Dana', to: 'Zed', text: 'hi', at: at(12), state: 'placed' },
    { kind: 'message', id: 'k2', from: 'Zed', to: 'Dana', text: 'back', at: at(12), state: 'placed' },
  ];
  fs.mkdirSync(store.ROOT, { recursive: true });
  fs.writeFileSync(path.join(store.ROOT, 'messages.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  const out = day.digest({ name: 'Dana', date: today, ...quiet });   // no readLog: the real record()
  const text = out.join('\n');
  assert.ok(out.includes('  Room posts: 1 (fleet 1)'), text);   // m2 malformed and m3 deleted are not counted
  assert.ok(out.includes('  Messages with other agents: 1 sent, 1 received'), text);
  assert.ok(!text.includes('SECRET-TEXT') && !text.includes('Zed'), text);
});
