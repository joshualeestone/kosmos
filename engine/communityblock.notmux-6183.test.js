'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#6183: every restart (sync and the account move's async one) writes the agent's Kosmos+ community section
 * through communityblock.tellAgent before it closes the session. That write read the file with instructions.read, whose
 * staleness asks tmux when the session began, synchronously: measured live on Linux (tools/test-linux-restart-async-live-6183.sh),
 * the only synchronous child process in an async restart, on both the running-agent and start-from-dead paths. The write needs the text and its version, not the staleness,
 * so it asks for none. The control shows the seam counts: a plain read does ask.
 *
 *   node --test engine/communityblock.notmux-6183.test.js
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-communityblock-6183-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
fs.mkdirSync(process.env.AGENT_WORKFORCE_WORKERS, { recursive: true });

const test = require('node:test');
const assert = require('node:assert/strict');
const cb = require('./communityblock');
const projects = require('./projects');
const instructions = require('./instructions');
const status = require('./status');

let asked = 0;
status.setSessionSource(() => { asked++; return 'nt6183\t1700000000\n'; });
test.after(() => { status.setSessionSource(null); fs.rmSync(SANDBOX, { recursive: true, force: true }); });

function agentFile(name, text) {
  const dir = path.join(process.env.AGENT_WORKFORCE_WORKERS, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), text);
}

test('control: a plain instructions.read asks tmux when the session began (the seam counts)', () => {
  agentFile('nt6183', '# nt6183\n\nmy own words\n');
  asked = 0;
  const r = instructions.read('nt6183');
  assert.equal(r.exists, true);
  assert.ok(asked > 0, 'instructions.read never reached the session source, so this file could not see tellAgent ask');
  assert.ok(r.staleness && typeof r.staleness.state === 'string', 'a plain read still carries its staleness');
});

test('#6183: tellAgent adds and takes out the community section without asking tmux', () => {
  agentFile('nt6183', '# nt6183\n\nmy own words\n');
  asked = 0;
  const on = cb.tellAgent('nt6183', true);
  assert.equal(on.state, projects.TOLD.TOLD, JSON.stringify(on));
  assert.equal(on.changed, true, 'the section was not written, so this proves nothing about the write');
  const off = cb.tellAgent('nt6183', false);
  assert.equal(off.state, projects.TOLD.TOLD, JSON.stringify(off));
  assert.equal(off.changed, true);
  assert.equal(asked, 0, 'tellAgent asked tmux ' + asked + ' time(s); inside a restart that is a synchronous child process');
  assert.ok(fs.readFileSync(path.join(process.env.AGENT_WORKFORCE_WORKERS, 'nt6183', 'CLAUDE.md'), 'utf8').includes('my own words'));
});

test('#6183: a read that asks for no staleness answers staleness: null, and the same text and version', () => {
  agentFile('nt6183', '# nt6183\n\nmy own words\n');
  asked = 0;
  const quiet = instructions.read('nt6183', undefined, { staleness: false });
  assert.equal(asked, 0);
  assert.equal(quiet.staleness, null);
  const plain = instructions.read('nt6183');
  assert.equal(quiet.text, plain.text);
  assert.equal(quiet.version, plain.version);
});

test('#6183: instructions.write still answers with its staleness by default (the editor save sends it to the browser)', () => {
  agentFile('nt6183', '# nt6183\n\nmy own words\n');
  const r = instructions.read('nt6183');
  const w = instructions.write('nt6183', '# nt6183\n\nmy own words, edited by hand\n', r.version, undefined, { who: 'person' });
  assert.ok(w.staleness && typeof w.staleness.state === 'string', 'a default write answered no staleness: ' + JSON.stringify(w.staleness));
  const q = instructions.write('nt6183', '# nt6183\n\nmy own words, edited again\n', w.version, undefined, { who: 'person' }, { staleness: false });
  assert.equal(q.staleness, null);
});

test('#6183: a write of unchanged bytes asked for no staleness does not ask tmux either', () => {
  agentFile('nt6183', '# nt6183\n\nmy own words\n');
  const r = instructions.read('nt6183');
  asked = 0;
  const w = instructions.write('nt6183', r.text, r.version, undefined, { who: 'person' }, { staleness: false });
  assert.equal(w.unchanged, true, 'not the unchanged path: ' + JSON.stringify(Object.keys(w)));
  assert.equal(asked, 0);
  assert.equal(w.staleness, null);
});
