'use strict';
require('../test-support/tmpscope-outside-home');   // first: every mkdtemp in this file lands in a per-process dir removed on exit (#4273)

/*
 * kosmos#10781 slice 4a: a per-agent "follow the newest" choice. With the hold on, an agent the person chose starts on
 * their own Claude Code (which updates itself), whatever state the held copy is in; with the hold off nothing is
 * written; turning the hold off and on keeps the choice; removing the agent clears it.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { skipOnWin32 } = require('../test-support/skip-on-win32');
const HOLD_OFFERED = skipOnWin32('it turns the hold on, and the hold is not offered on Windows in this slice (isOn is false there)');
const held = require('./heldclaude');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'heldfollow-10781-'));
let n = 0;
function board({ on = true, current = '2.1.353' } = {}) {
  const r = path.join(SANDBOX, 'b' + (n++), held.DIR);
  fs.mkdirSync(path.join(r, current), { recursive: true });
  fs.writeFileSync(path.join(r, 'settings.json'), JSON.stringify({ on }));
  fs.writeFileSync(path.join(r, 'current'), current + '\n');
  fs.writeFileSync(path.join(r, current, 'claude'), '#!/bin/sh\n', { mode: 0o755 });
  return r;
}
const hold = (r, on) => fs.writeFileSync(path.join(r, 'settings.json'), JSON.stringify({ on }));
const OWN = '/usr/local/bin/claude-own';

test('an agent that follows the newest starts on the person\'s own copy; the others keep the held one', { skip: HOLD_OFFERED }, () => {
  const r = board();
  assert.strictEqual(held.pick(OWN, { root: r, name: 'ava' }).copy, 'held', 'CONTROL: before the choice, the held copy');
  assert.strictEqual(held.setFollow('ava', true, { root: r }), true);
  const got = held.pick(OWN, { root: r, name: 'ava' });
  assert.deepStrictEqual([got.copy, got.bin, got.why, got.version], ['own', OWN, held.WHY.FOLLOW, '2.1.353']);
  assert.strictEqual(held.pick(OWN, { root: r, name: 'bo' }).copy, 'held', 'another agent is not affected');
  assert.strictEqual(held.pick(OWN, { root: r }).copy, 'held', 'no name, no choice to honour');
  assert.strictEqual(held.setFollow('ava', false, { root: r }), true);
  assert.strictEqual(held.pick(OWN, { root: r, name: 'ava' }).copy, 'held', 'turned off again');
  assert.ok(!fs.existsSync(path.join(r, 'follow.json')), 'the last name removed removes the file');
});

test('a follower never depends on the held copy: a missing program is still the follow reason', { skip: HOLD_OFFERED }, () => {
  const r = board();
  held.setFollow('ava', true, { root: r });
  fs.unlinkSync(path.join(r, '2.1.353', 'claude'));
  assert.strictEqual(held.pick(OWN, { root: r, name: 'bo' }).why, held.WHY.MISSING, 'CONTROL: the held copy is missing');
  assert.strictEqual(held.pick(OWN, { root: r, name: 'ava' }).why, held.WHY.FOLLOW);
});

test('nothing is written while the hold is off, and turning it off and on keeps the choice', { skip: HOLD_OFFERED }, () => {
  const off = board({ on: false });
  assert.strictEqual(held.setFollow('ava', true, { root: off }), false);
  assert.ok(!fs.existsSync(path.join(off, 'follow.json')));
  assert.strictEqual(held.pick(OWN, { root: off, name: 'ava' }).why, held.WHY.OFF);
  const r = board();
  held.setFollow('ava', true, { root: r });
  hold(r, false);
  held.forget('ava', { root: r });   // what a start with the hold off does (the CLI forgets the record)
  hold(r, true);
  assert.strictEqual(held.follows('ava', { root: r }), true, 'the choice survives the hold being off for a while');
});

test('removing the agent clears its choice; bad names are refused and never written', { skip: HOLD_OFFERED }, () => {
  const r = board();
  held.setFollow('ava', true, { root: r });
  held.setFollow('bo', true, { root: r });
  held.forget('ava', { root: r, removed: true });
  assert.deepStrictEqual([held.follows('ava', { root: r }), held.follows('bo', { root: r })], [false, true]);
  for (const bad of ['', '../x', 'a/b', '.hidden', 'x'.repeat(200), null]) assert.strictEqual(held.setFollow(bad, true, { root: r }), false, String(bad));
  fs.writeFileSync(path.join(r, 'follow.json'), JSON.stringify({ agents: ['bo', '../evil', 7] }));
  assert.strictEqual(held.follows('../evil', { root: r }), false, 'a bad name in the file is ignored');
  assert.strictEqual(held.follows('bo', { root: r }), true);
  fs.writeFileSync(path.join(r, 'follow.json'), '{ not json');
  assert.strictEqual(held.follows('bo', { root: r }), false, 'an unreadable file follows nobody');
  assert.strictEqual(held.setFollow('bo', true, { root: r }), true, 'and a new choice replaces it');
  assert.strictEqual(held.follows('bo', { root: r }), true);
});

test('the supervisor\'s call passes the agent\'s name, so its choice is honoured and recorded', { skip: HOLD_OFFERED }, () => {
  const r = board();
  held.setFollow('ava', true, { root: r });
  const out = (name) => execFileSync(process.execPath, [path.join(__dirname, 'heldclaude.js'), 'pick', name, OWN, r, ''], { encoding: 'utf8' });
  assert.match(out('bo'), /^BIN .*2\.1\.353/, 'CONTROL: another agent gets the held copy');
  assert.strictEqual(out('ava'), 'BIN ' + OWN + '\n');
  assert.strictEqual(held.read('ava', { root: r }).why, held.WHY.FOLLOW, 'the record says why');
});

/* The page's switch (web/index.html paintFollowRow), run with a stand-in page and server answers. */
function pagePaint() {
  const vm = require('node:vm');
  const html = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');
  const i = html.indexOf('async function paintFollowRow(a) {');
  const j = html.indexOf('\nasync function paintModelPicker', i);
  assert.ok(i >= 0 && j > i, 'paintFollowRow is in the page');
  const el = (extra) => Object.assign({ hidden: true, disabled: false, textContent: '', onclick: null, attrs: {},
    classList: { on: false, toggle(_c, v) { this.on = v; } }, setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k]; } }, extra);
  const els = { 'd-follow-row': el(), 'd-follow-toggle': el(), 'd-follow-msg': el() };
  const ctx = { document: { getElementById: (id) => els[id] || null }, CURRENT: null, answers: [], posts: [] };
  ctx.fetch = async (url, opts) => {
    if (opts && opts.method === 'POST') ctx.posts.push({ url, body: JSON.parse(opts.body) });
    const a = ctx.answers.shift();
    return { ok: a.status === 200, status: a.status, json: async () => a.body };
  };
  vm.runInNewContext(html.slice(i, j) + '\nthis.paintFollowRow = paintFollowRow;', ctx);
  return { ctx, els };
}

test('the page shows the switch only when offered, for a Claude agent still on screen, and saves the choice', async () => {
  const { ctx, els } = pagePaint();
  const row = els['d-follow-row'], btn = els['d-follow-toggle'], msg = els['d-follow-msg'];
  const ava = { sessionName: 'ava', runner: 'claude' };
  ctx.CURRENT = ava; ctx.answers.push({ status: 200, body: { offered: false, on: false } });
  await ctx.paintFollowRow(ava);
  assert.equal(row.hidden, true, 'not offered: hidden');
  ctx.answers.push({ status: 200, body: { offered: true, on: false } });
  await ctx.paintFollowRow(ava);
  assert.equal(row.hidden, false, 'CONTROL: offered, shown');
  assert.equal(btn.attrs['aria-checked'], 'false');
  ctx.answers.push({ status: 200, body: { offered: true, on: true } });
  await btn.onclick();
  assert.deepEqual(ctx.posts.at(-1).body, { on: true });
  assert.equal(btn.attrs['aria-checked'], 'true', 'aria-checked follows the saved answer');
  assert.match(msg.textContent, /^Saved\. This agent uses your own Claude Code/);
  ctx.answers.push({ status: 409, body: { error: 'nothing to choose' } });
  await btn.onclick();
  assert.equal(msg.textContent, 'Not saved: nothing to choose.');
  assert.equal(btn.attrs['aria-checked'], 'true', 'a refusal leaves the switch as it was');
  const codex = { sessionName: 'cody', runner: 'codex' };
  ctx.CURRENT = codex; ctx.answers.push({ status: 200, body: { offered: true, on: false } });   // offered, so only the runner rule can hide it
  await ctx.paintFollowRow(codex);
  assert.equal(row.hidden, true, 'a Codex agent never gets the switch');
  ctx.answers.length = 0;
  ctx.CURRENT = { sessionName: 'bo', runner: 'claude' }; ctx.answers.push({ status: 200, body: { offered: true, on: true } });
  await ctx.paintFollowRow(ava);
  assert.equal(row.hidden, true, 'the panel moved to another agent while the read was out: not drawn');
});
