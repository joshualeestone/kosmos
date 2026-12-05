'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9965: status.repliedSinceStart, the reading an account move uses to skip asking a session that has answered
 * nothing since it started (it has nothing to hand over). Claude Code writes no transcript before a session's first
 * message, so a fresh session's newest transcript is the previous session's: its last reply is older than the start.
 * Transcripts are planted in the agent's own folder, as status.earlier-model-6716.test.js plants them.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SB = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-replied-since-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SB, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SB, 'workers');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = path.join(SB, 'config');
process.env.AGENT_WORKFORCE_HOME = path.join(SB, 'home');

const create = require('./create');
const status = require('./status');
test.after(() => fs.rmSync(SB, { recursive: true, force: true }));

function session(name, file, rows, ageSec) {
  const dir = create.workerDir(name);
  fs.mkdirSync(dir, { recursive: true });
  const real = fs.realpathSync(dir);
  const proj = path.join(SB, 'config', 'projects', real.replace(/[^A-Za-z0-9]/g, '-'));
  fs.mkdirSync(proj, { recursive: true });
  const full = path.join(proj, file);
  fs.writeFileSync(full, rows.map((r) => JSON.stringify({ cwd: real, ...r })).join('\n') + '\n');
  const t = Date.now() / 1000 - ageSec;
  fs.utimesSync(full, t, t);
  return full;
}
const START = Date.parse('2026-12-04T18:30:33Z');
const at = (ms) => new Date(ms).toISOString();
const reply = (ms, model = 'claude-opus-5-5') => ({ type: 'assistant', timestamp: at(ms), message: { model } });
const prompt = (ms) => ({ type: 'user', timestamp: at(ms), message: { content: 'hi' } });

test('a fresh session: the newest transcript is the previous session\'s, last answered before this start, so false', () => {
  session('fresh', 'old.jsonl', [prompt(START - 120000), reply(START - 60000)], 60);
  assert.equal(status.repliedSinceStart('fresh', 'fresh', START), false);
});

test('CONTROL: a session that has answered since its start reads true', () => {
  session('worked', 'old.jsonl', [reply(START - 600000)], 600);
  session('worked', 'new.jsonl', [prompt(START + 5000), reply(START + 9000)], 5);
  assert.equal(status.repliedSinceStart('worked', 'worked', START), true);
});

test('a reply in the same second as the start counts as since it (tmux reads whole seconds)', () => {
  session('edge', 'new.jsonl', [reply(START)], 5);
  assert.equal(status.repliedSinceStart('edge', 'edge', START), true);
  assert.equal(status.repliedSinceStart('edge', 'edge', START + 1), false, 'CONTROL: one millisecond later the same reply is before the start');
});

test('a new session holding a prompt and no answer yet cannot be told: null (the move asks, as before)', () => {
  session('midturn', 'old.jsonl', [reply(START - 600000)], 600);
  session('midturn', 'new.jsonl', [prompt(START + 5000)], 5);
  assert.equal(status.repliedSinceStart('midturn', 'midturn', START), null);
});

test('an API error or a <synthetic> row is not an answer: a new file holding only those cannot be told', () => {
  session('erred', 'old.jsonl', [reply(START - 600000)], 600);
  session('erred', 'new.jsonl', [prompt(START + 5000), { type: 'assistant', timestamp: at(START + 6000), isApiErrorMessage: true, message: { model: '<synthetic>' } }], 5);
  assert.equal(status.repliedSinceStart('erred', 'erred', START), null);
});

test('no transcript at all, or no readable start: null', () => {
  assert.equal(status.repliedSinceStart('nobody-ever', 'nobody-ever', START), null);
  session('nostart', 'old.jsonl', [reply(START - 60000)], 60);
  assert.equal(status.repliedSinceStart('nostart', 'nostart', null), null);
  assert.equal(status.repliedSinceStart('nostart', 'nostart', NaN), null);
  assert.equal(status.repliedSinceStart('nostart', 'nostart', START), false, 'CONTROL: the same file with a start reads false');
});
