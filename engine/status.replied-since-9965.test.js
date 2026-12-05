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
  // kosmos#9965 review 2: the reader also asks whether the file was written since the start, so a file stands dated by
  // its own newest row (as Claude Code leaves it), not by when the test wrote it.
  const times = rows.map((r) => Date.parse(r.timestamp)).filter(Number.isFinite);
  if (times.length) { const m = Math.max(...times) / 1000; fs.utimesSync(full, m, m); }
  return full;
}
const START = Date.parse('2026-12-04T18:30:33Z');
const ROOT = { root: path.join(SB, 'config') };   // the config folder the running process reads
const at = (ms) => new Date(ms).toISOString();
const reply = (ms, model = 'claude-opus-5-5') => ({ type: 'assistant', timestamp: at(ms), message: { model } });
const prompt = (ms) => ({ type: 'user', timestamp: at(ms), message: { content: 'hi' } });

test('a fresh session: the newest transcript is the previous session\'s, last answered before this start, so false', () => {
  session('fresh', 'old.jsonl', [prompt(START - 120000), reply(START - 60000)], 60);
  assert.equal(status.repliedSinceStart('fresh', 'fresh', START, ROOT), false);
});

test('CONTROL: a session that has answered since its start reads true', () => {
  session('worked', 'old.jsonl', [reply(START - 600000)], 600);
  session('worked', 'new.jsonl', [prompt(START + 5000), reply(START + 9000)], 5);
  assert.equal(status.repliedSinceStart('worked', 'worked', START, ROOT), true);
});

test('a reply in the same second as the start counts as since it (tmux reads whole seconds)', () => {
  session('edge', 'new.jsonl', [reply(START)], 5);
  assert.equal(status.repliedSinceStart('edge', 'edge', START, ROOT), true);
  assert.equal(status.repliedSinceStart('edge', 'edge', START + 1, ROOT), false, 'CONTROL: one millisecond later the same reply is before the start');
});

test('a new session holding a prompt and no answer yet cannot be told: null (the move asks, as before)', () => {
  session('midturn', 'old.jsonl', [reply(START - 600000)], 600);
  session('midturn', 'new.jsonl', [prompt(START + 5000)], 5);
  assert.equal(status.repliedSinceStart('midturn', 'midturn', START, ROOT), null);
});

test('an API error or a <synthetic> row is not an answer: a new file holding only those cannot be told', () => {
  session('erred', 'old.jsonl', [reply(START - 600000)], 600);
  session('erred', 'new.jsonl', [prompt(START + 5000), { type: 'assistant', timestamp: at(START + 6000), isApiErrorMessage: true, message: { model: '<synthetic>' } }], 5);
  assert.equal(status.repliedSinceStart('erred', 'erred', START, ROOT), null);
});

test('no transcript at all, or no readable start: null', () => {
  assert.equal(status.repliedSinceStart('nobody-ever', 'nobody-ever', START, ROOT), null);
  session('nostart', 'old.jsonl', [reply(START - 60000)], 60);
  assert.equal(status.repliedSinceStart('nostart', 'nostart', null, ROOT), null);
  assert.equal(status.repliedSinceStart('nostart', 'nostart', NaN, ROOT), null);
  assert.equal(status.repliedSinceStart('nostart', 'nostart', START, ROOT), false, 'CONTROL: the same file with a start reads false');
});

/* Review 2: an old reply alone is not enough. The file found is the agent's own OLD one also when its current session's
   file cannot be seen, or when the session resumed an old conversation. */
test('review 2: a file not under the running process\'s own projects folder (a vendor account\'s) cannot be told', () => {
  session('vendor', 'old.jsonl', [reply(START - 60000)], 60);
  const other = path.join(SB, 'kosmos-deepseek-work');
  fs.mkdirSync(path.join(other, 'projects'), { recursive: true });
  assert.equal(status.repliedSinceStart('vendor', 'vendor', START, { root: other }), null);
  assert.equal(status.repliedSinceStart('vendor', 'vendor', START, ROOT), false, 'CONTROL: under its own folder it reads false');
  assert.equal(status.repliedSinceStart('vendor', 'vendor', START, {}), null, 'no root given: cannot be told');
});

test('review 2: a projects folder shared by link still matches', () => {
  session('linked', 'old.jsonl', [reply(START - 60000)], 60);
  const acct = path.join(SB, 'claude-account-x');
  fs.mkdirSync(acct, { recursive: true });
  fs.symlinkSync(path.join(SB, 'config', 'projects'), path.join(acct, 'projects'), 'dir');
  assert.equal(status.repliedSinceStart('linked', 'linked', START, { root: acct }), false);
});

test('review 2: a file written at or after the start (a resumed conversation, a prompt) cannot be told', () => {
  const f = session('resumed', 'old.jsonl', [reply(START - 3600000)], 3600);
  const t = (START + 2000) / 1000;
  fs.utimesSync(f, t, t);
  assert.equal(status.repliedSinceStart('resumed', 'resumed', START, ROOT), null);
  const b = (START - 1000) / 1000;
  fs.utimesSync(f, b, b);
  assert.equal(status.repliedSinceStart('resumed', 'resumed', START, ROOT), false, 'CONTROL: untouched since before the start');
});

/* Review 3 (W2): a stale registry entry names an OLD file while the session writes another. transcriptFor takes the
   registry's pick first, so a newer transcript beside it must make the reading "cannot be told". */
test('review 3: a stale registry pick with a newer transcript beside it cannot be told', () => {
  session('staled', 'old-id.jsonl', [reply(START - 3600000)], 3600);
  const reg = path.join(SB, 'config', 'agent-registry');
  fs.mkdirSync(reg, { recursive: true });
  fs.writeFileSync(path.join(reg, 'staled_0.0.json'), JSON.stringify({ session_name: 'staled', session_id: 'old-id' }));
  assert.equal(status.repliedSinceStart('staled', 'staled', START, ROOT), false, 'CONTROL: the registry pick alone, nothing newer beside it');
  const other = session('staled', 'current.jsonl', [prompt(START + 3000)], 1);
  const t = (START + 3000) / 1000;
  fs.utimesSync(other, t, t);
  assert.equal(status.repliedSinceStart('staled', 'staled', START, ROOT), null);
});

/* Review 3 (W1): "unset" only when the ps text shows an environment at all. */
test('review 3: rootFromPsEnv reads the folder, the default only with an environment shown, else null', () => {
  const home = require('node:os').homedir();
  assert.equal(status.rootFromPsEnv('123 claude --model m HOME=/Users/a PATH=/bin CLAUDE_CONFIG_DIR=/Users/a/.claude-account-b'), '/Users/a/.claude-account-b');
  assert.equal(status.rootFromPsEnv('123 claude --model m HOME=/Users/a PATH=/bin'), path.join(home, '.claude'), 'unset, with the environment shown');
  assert.equal(status.rootFromPsEnv('123 claude --model m'), null, 'no environment shown: unreadable, never the default');
  assert.equal(status.rootFromPsEnv(''), null);
});
