'use strict';
/* kosmos#11560: `kosmos feedback withdraw` in the Windows CLI (tools/windows/kosmos-cli.js), against the real engine in a
   throwaway data folder. It runs on any platform: the CLI is plain node. */
require('./test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');

const CLI_FILE = path.join(__dirname, 'tools', 'windows', 'kosmos-cli.js');

function home() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-win-fbwd-'));
  const env = Object.assign({}, process.env, { AGENT_WORKFORCE_DATA: root, AGENT_WORKFORCE_FEEDBACK_URL: 'http://127.0.0.1:9/api/feedback',
    KOSMOS_AGENT_TOKEN: '', TMUX: '', TMUX_PANE: '' });
  delete env.KOSMOS_WORLD;
  return (args) => {
    const r = cp.spawnSync(process.execPath, [CLI_FILE, ...args], { env, input: '', encoding: 'utf8', timeout: 60000 });
    return { code: r.status, out: String(r.stdout).replace(/\r?\n$/, ''), err: String(r.stderr).replace(/\r?\n$/, '') };
  };
}

test('withdraw takes the one line out of today\'s report and says what it cannot reach', () => {
  const cli = home();
  assert.equal(cli(['feedback', 'write', 'First point stays.\n- the client name slipped in here\nLast point stays.']).code, 0);
  const r = cli(['feedback', 'withdraw', 'the client', 'name']);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^Withdrew the line from today's product-feedback report/, r.out);
  assert.match(r.out, /a card, a summary\) is not changed by this\.$/);
  assert.doesNotMatch(r.out, /SAVED/);
  const show = cli(['feedback', 'show']).out;
  assert.doesNotMatch(show, /client name/);
  assert.match(show, /- \(a line was withdrawn by the agent, /);
  assert.match(show, /First point stays\.[\s\S]*Last point stays\./, 'CONTROL: the other lines are untouched');
});

test('refusals change nothing and say why, as on the Mac', () => {
  const cli = home();
  const none = cli(['feedback', 'withdraw', 'anything']);
  assert.equal(none.code, 2); assert.match(none.err, /no report of yours for today/);
  assert.equal(cli(['feedback', 'write', 'point a one\npoint a two\nother']).code, 0);
  const many = cli(['feedback', 'withdraw', 'point a']);
  assert.equal(many.code, 2); assert.match(many.err, /Several lines[\s\S]*  point a one\n  point a two$/);
  const nomatch = cli(['feedback', 'withdraw', 'nothing starts so']);
  assert.equal(nomatch.code, 2); assert.match(nomatch.err, /No line of your report that day starts with those words/);
  const empty = cli(['feedback', 'withdraw']);
  assert.equal(empty.code, 2); assert.match(empty.err, /Say which line/);
  const bad = cli(['feedback', 'withdraw', '--date', '2999-01-01', 'other']);
  assert.equal(bad.code, 2); assert.match(bad.err, /real day/);
  assert.match(cli(['feedback', 'show']).out, /point a one\npoint a two\nother/, 'nothing was changed by any refusal');
});

test('help lists feedback withdraw', () => {
  const r = home()(['feedback', 'help']);
  assert.match(r.out + r.err, /kosmos feedback withdraw \[--date YYYY-MM-DD\]/);
});
