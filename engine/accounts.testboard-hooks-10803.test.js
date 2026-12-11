'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10803 slice 2: a built test board on Windows with its own data folder but the person's real home rewrote the
 * real ~/.claude/settings.json hooks to its own test copy (12-11, 20 minutes; #9087 before it). wireDefaultHooks now
 * leaves the account's real settings file alone on such a board, and still wires a test board's OWN settings file.
 * The platform is injected; the "real home" is a temp folder, so nothing here touches this machine's settings.
 *
 *   node --test engine/accounts.testboard-hooks-10803.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const accounts = require('./accounts');

function setup(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-10803h-'));
  const saved = { home: process.env.AGENT_WORKFORCE_HOME, settings: process.env.AGENT_WORKFORCE_CLAUDE_SETTINGS, data: process.env.AGENT_WORKFORCE_DATA };
  process.env.AGENT_WORKFORCE_HOME = home;
  delete process.env.AGENT_WORKFORCE_CLAUDE_SETTINGS;
  t.after(() => {
    for (const [k, v] of [['AGENT_WORKFORCE_HOME', saved.home], ['AGENT_WORKFORCE_CLAUDE_SETTINGS', saved.settings], ['AGENT_WORKFORCE_DATA', saved.data]]) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  });
  const script = path.join(home, 'app', 'engine', 'kosmos-report-hook.js');
  fs.mkdirSync(path.dirname(script), { recursive: true });
  fs.writeFileSync(script, '// stand-in\n');
  const node = path.join(home, 'runtime', 'node.exe');
  fs.mkdirSync(path.dirname(node), { recursive: true });
  fs.writeFileSync(node, '');
  return { home, script, node, settings: path.join(home, '.claude', 'settings.json') };
}
const wire = (s, extra) => accounts.wireDefaultHooks(Object.assign({ platform: 'win32', bundleRoot: s.home, script: s.script, node: s.node }, extra));

test('a board with its own data folder leaves the REAL home\'s settings file alone, and says why', (t) => {
  const s = setup(t);
  fs.mkdirSync(path.dirname(s.settings), { recursive: true });
  fs.writeFileSync(s.settings, '{"theirs":true}\n');
  const before = fs.readFileSync(s.settings, 'utf8');
  const r = wire(s, { env: { AGENT_WORKFORCE_DATA: path.join(s.home, 'testdata') }, realHome: s.home });
  assert.equal(r.skipped, true, JSON.stringify(r));
  assert.equal(r.wired, false);
  assert.match(r.because, /its own data folder/);
  assert.equal(fs.readFileSync(s.settings, 'utf8'), before, 'the person\'s settings file was written');
});

test('CONTROL: the same board with no data folder of its own wires the file (the product)', (t) => {
  const s = setup(t);
  const r = wire(s, { env: {}, realHome: s.home });
  assert.equal(r.wired, true, JSON.stringify(r));
  assert.ok(fs.readFileSync(s.settings, 'utf8').includes('kosmos-report-hook'), 'no hook written');
});

test('a test board with its own home wires its OWN settings file (outside the real home)', (t) => {
  const s = setup(t);
  const real = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-10803real-'));
  const r = wire(s, { env: { AGENT_WORKFORCE_DATA: path.join(s.home, 'testdata') }, realHome: real });
  assert.equal(r.wired, true, JSON.stringify(r));
  assert.ok(fs.readFileSync(s.settings, 'utf8').includes('kosmos-report-hook'));
  assert.ok(!fs.existsSync(path.join(real, '.claude', 'settings.json')), 'the real home was written');
});

test('a named world\'s data folder alone does not make the product a test board (preWorldEnv)', (t) => {
  const s = setup(t);
  const real = s.home;
  /* A board serving a named world carries that world's AGENT_WORKFORCE_DATA with its world marker; worlds.preWorldEnv
     takes it back off, as the task guard reads it. */
  const env = { KOSMOS_WORLD: 'work', AGENT_WORKFORCE_HOME: s.home };
  require('./worlds').applyAgentWorldEnv(env);
  assert.ok(env.AGENT_WORKFORCE_DATA, 'CONTROL: the world gave the env a data folder: ' + JSON.stringify(Object.keys(env)));
  const r = wire(s, { env, realHome: real });
  assert.equal(r.wired, true, JSON.stringify(r));
});

test('the launch-time call is gated the same way (win32launch reads wireDefaultHooks): the real process env counts', (t) => {
  const s = setup(t);
  process.env.AGENT_WORKFORCE_DATA = path.join(s.home, 'testdata');
  fs.mkdirSync(path.dirname(s.settings), { recursive: true });
  fs.writeFileSync(s.settings, '{}\n');
  const r = wire(s, { realHome: s.home });   // no env injected: process.env, as a supervisor's launch reads it
  assert.equal(r.skipped, true, JSON.stringify(r));
  assert.equal(fs.readFileSync(s.settings, 'utf8'), '{}\n');
});
