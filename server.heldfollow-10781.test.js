'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#4273)

/*
 * kosmos#10781 slice 4a: GET/POST /api/agent/<name>/claude-follow, the agent panel's "Use your own Claude
 * Code" switch. Offered only while the hold is on; a write is refused (409) while it is off, for an agent this board
 * does not have (404), and for a body without on: true or false (400). A read for an agent with no job answers
 * offered: false (kosmos-CARDNUM), so the panel's read logs no 404. The answer is what heldclaude then honours.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
const jobfix = require('./test-support/jobfixture');
const HOLD_OFFERED = require('./test-support/skip-on-win32').skipOnWin32('it turns the hold on, and the hold is not offered on Windows in this slice (isOn is false there)');

const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'srv-heldfollow-10781-'));
const HOME = nodePath.join(SANDBOX, 'home');
const BIN = nodePath.join(SANDBOX, 'bin');
for (const d of [HOME, BIN, nodePath.join(SANDBOX, 'data'), nodePath.join(SANDBOX, 'workers'),
  nodePath.join(SANDBOX, 'launch'), nodePath.join(SANDBOX, 'projects')]) fs.mkdirSync(d, { recursive: true });
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = nodePath.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = nodePath.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = nodePath.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_SYSTEMD_DIR = nodePath.join(process.env.AGENT_WORKFORCE_LAUNCH, 'systemd', 'user');
process.env.AGENT_WORKFORCE_PROJECTS = nodePath.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = nodePath.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_TRASH = nodePath.join(SANDBOX, 'trash');   // Delete what is left moves files here, never the real Trash
const CLAUDE_BIN = nodePath.join(BIN, 'claude');
const TMUX_BIN = nodePath.join(BIN, 'tmux');
for (const b of [CLAUDE_BIN, TMUX_BIN]) fs.writeFileSync(b, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
process.env.AGENT_WORKFORCE_CLAUDE_BIN = CLAUDE_BIN;
process.env.AGENT_WORKFORCE_TMUX_BIN = nodePath.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = nodePath.join(SANDBOX, 'panes.txt');

const create = require('./engine/create');
const fleet = require('./test-support/fleet');
const held = require('./engine/heldclaude');
const systemd = jobfix.systemdStub();
const fakeRun = (file, args) => systemd(file, args) || (Array.isArray(args) && args[0] === 'has-session' ? { ok: false, code: 1 } : { ok: true, stdout: '' });
create.setRunner(fakeRun);
require('./engine/remove').setRunner(fakeRun);
require('./engine/delete-leftover').setRunner(fakeRun);

function born(name, runner = 'claude') {
  fs.mkdirSync(create.AGENTS_DIR, { recursive: true });
  fs.mkdirSync(create.workerDir(name), { recursive: true });
  fs.writeFileSync(jobfix.jobPath(name), jobfix.jobFor(name, CLAUDE_BIN, TMUX_BIN, null, null, runner), 'utf8');
  assert.ok(create.readJob(name), 'fixture: the agent\'s job is readable');
  return name;
}
const R = held.root();
function hold(on) {
  fs.mkdirSync(R, { recursive: true });
  fs.writeFileSync(nodePath.join(R, 'settings.json'), JSON.stringify({ on }));
}

const { start, server } = require('./server');
let base = '';
test.before(async () => { await start(0); base = 'http://127.0.0.1:' + server.address().port; });
test.after(() => {
  fleet.restore();
  try { server.close(); } catch { /* the port is going away anyway */ }
  create.setRunner(null);
  require('./engine/remove').setRunner(null);
  require('./engine/delete-leftover').setRunner(null);
});
const get = async (name) => { const r = await fetch(base + '/api/agent/' + encodeURIComponent(name) + '/claude-follow'); return { status: r.status, body: await r.json() }; };
const post = async (name, body) => {
  const r = await fetch(base + '/api/agent/' + encodeURIComponent(name) + '/claude-follow', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};

test('while the hold is off the switch is not offered, and setting it is refused with nothing written', async () => {
  born('ava');
  hold(false);
  assert.deepEqual((await get('ava')).body, { offered: false, on: false });
  const p = await post('ava', { on: true });
  assert.equal(p.status, 409);
  assert.match(p.body.error, /not keeping its own copy of Claude Code/);
  assert.ok(!fs.existsSync(nodePath.join(R, 'follow.json')));
});

test('with the hold on it is offered, and a round trip is what heldclaude honours', { skip: HOLD_OFFERED }, async () => {
  born('ava');
  hold(true);
  assert.deepEqual((await get('ava')).body, { offered: true, on: false }, 'CONTROL: offered, not chosen yet');
  const on = await post('ava', { on: true });
  assert.equal(on.status, 200);
  assert.equal(on.body.on, true);
  assert.equal(held.follows('ava'), true);
  assert.deepEqual((await get('ava')).body, { offered: true, on: true });
  assert.equal((await post('ava', { on: false })).body.on, false);
  assert.equal(held.follows('ava'), false);
});

test('an unknown agent reads as not offered, a write for it is 404, a bad body is 400, and none writes', { skip: HOLD_OFFERED }, async () => {
  hold(true);
  born('known');
  assert.deepEqual((await get('known')).body, { offered: true, on: false }, 'CONTROL: with the hold on, an agent with a job is offered the choice');
  const g = await get('nobody-here');
  assert.equal(g.status, 200, 'kosmos-CARDNUM: a read is not an error, so no 404 lands in the page\'s console');
  assert.deepEqual(g.body, { offered: false, on: false }, 'nothing to choose for a name with no job, even with the hold on');
  assert.equal((await post('nobody-here', { on: true })).status, 404);
  assert.equal(held.follows('nobody-here'), false);
  born('bo');
  for (const bad of [{}, { on: 'yes' }, { on: 1 }, null]) assert.equal((await post('bo', bad)).status, 400, JSON.stringify(bad));
  assert.equal(held.follows('bo'), false);
});

test('an agent that does not run Claude Code is never offered the choice, and setting it is refused', { skip: HOLD_OFFERED }, async () => {
  hold(true);
  born('cody', 'codex');
  assert.equal(create.readJob('cody').runner, 'codex', 'fixture: the job reads as a Codex agent');
  assert.deepEqual((await get('cody')).body, { offered: false, on: false });
  const refused = await post('cody', { on: true });
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /does not run Claude Code/, 'the refusal names the real reason, not the hold');
  assert.equal(held.follows('cody'), false);
});

/* The page's switch (web/index.html paintFollowRow), run with a stand-in page and server answers. */
function pagePaint() {
  const vm = require('node:vm');
  const html = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
  const i = html.indexOf('let FOLLOW_PAINT = 0,');
  const j = html.indexOf('\nasync function paintModelPicker', i);
  assert.ok(i >= 0 && j > i, 'paintFollowRow is in the page');
  const el = (extra) => Object.assign({ hidden: true, disabled: false, textContent: '', onclick: null, attrs: {},
    classList: { on: false, toggle(_c, v) { this.on = v; } }, setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; }, getAttribute(k) { return this.attrs[k]; } }, extra);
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

test('#10781 4a: the page shows the switch only when offered, for a Claude agent still on screen, and saves the choice', async () => {
  const { ctx, els } = pagePaint();
  const row = els['d-follow-row'], btn = els['d-follow-toggle'], msg = els['d-follow-msg'];
  const cards = fleet.install([fleet.agent('ava'), fleet.agent('cody', { state: 'idle', runner: 'codex', command: 'node', screen: '\u203a Ask Codex to do anything' }), fleet.agent('bo'), fleet.agent('cyd')]).agents;
  const card = (n) => { const c = cards.find((x) => x.name === n || x.sessionName === n || x.sessionName === n + '-discord'); assert.ok(c, 'fixture: a real card for ' + n); return c; };
  const ava = card('ava');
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
  let release; ctx.answers.push({ status: 200, body: { offered: true, on: false } });
  const slow = ctx.fetch; ctx.fetch = async (u, o) => { await new Promise((ok) => { release = ok; }); return slow(u, o); };
  const first = btn.onclick();
  assert.equal(btn.attrs['aria-disabled'], 'true', 'saving: marked busy, and focus is kept (not disabled)');
  const before = ctx.posts.length;
  await btn.onclick();
  assert.equal(ctx.posts.length, before, 'a second press while saving sends nothing');
  release(); await first; ctx.fetch = slow;
  // One agent's save in flight never blocks another agent's switch.
  let holdA; ctx.answers.push({ status: 200, body: { offered: true, on: true } });
  ctx.fetch = async (u, o) => { if (o && o.method === 'POST' && u.includes('/ava/')) await new Promise((ok) => { holdA = ok; }); return slow(u, o); };
  const aSaving = btn.onclick();
  const bo = card('bo'); ctx.CURRENT = bo;
  ctx.answers.push({ status: 200, body: { offered: true, on: false } });
  await ctx.paintFollowRow(bo);
  assert.equal(btn.attrs['aria-disabled'], undefined, 'another agent\'s switch is not marked busy');
  ctx.answers.push({ status: 200, body: { offered: true, on: true } });
  await btn.onclick();
  assert.ok(ctx.posts.at(-1).url.includes('/bo/'), 'and it saves');
  holdA(); await aSaving; ctx.fetch = slow; ctx.CURRENT = ava;
  ctx.answers.push({ status: 200, body: { offered: true, on: false } }); await ctx.paintFollowRow(ava);
  // Saves end in any order; the busy mark always shows the agent on screen.
  const gate = {}; ctx.answers.length = 0;
  const route = { 'GET bo': { offered: true, on: true }, 'GET cyd': { offered: true, on: false }, 'GET ava': { offered: true, on: false }, 'POST ava': { offered: true, on: true }, 'POST bo': { offered: true, on: false } };
  ctx.fetch = async (u, o) => {
    const who = u.split('/')[3]; const m = (o && o.method) || 'GET';
    if (m === 'POST') { ctx.posts.push({ url: u, body: JSON.parse(o.body) }); await new Promise((ok) => { gate[who] = ok; }); }
    return { ok: true, status: 200, json: async () => route[m + ' ' + who] };
  };
  route['POST cyd'] = { offered: true, on: true };
  const aGo = btn.onclick();                                   // A (ava) starts saving
  ctx.CURRENT = bo; await ctx.paintFollowRow(bo);
  const bGo = btn.onclick();                                   // B starts saving
  const cyd = card('cyd'); ctx.CURRENT = cyd; await ctx.paintFollowRow(cyd);
  assert.equal(btn.attrs['aria-disabled'], undefined, 'a third agent with no save of its own is usable');
  const cGo = btn.onclick();                                   // C starts saving
  ctx.CURRENT = bo; await ctx.paintFollowRow(bo);
  assert.equal(btn.attrs['aria-disabled'], 'true', 'back on B: busy, B has not finished');
  assert.equal(msg.textContent, 'Saving…');
  gate.ava(); await aGo;                                       // A ends while busy B is on screen
  assert.equal(btn.attrs['aria-disabled'], 'true', 'A ending does not mark B usable while B is still saving');
  ctx.CURRENT = ava; await ctx.paintFollowRow(ava);            // A, done, on screen; B and C still out
  assert.equal(btn.attrs['aria-disabled'], undefined, 'CONTROL: A is usable');
  gate.cyd(); await cGo;                                       // C ends while resting A is on screen and B is out
  assert.equal(btn.attrs['aria-disabled'], undefined, 'C ending does not mark the resting agent busy');
  ctx.CURRENT = bo; await ctx.paintFollowRow(bo);
  gate.bo(); await bGo;
  assert.equal(btn.attrs['aria-disabled'], undefined, 'B finishing makes it usable');
  ctx.fetch = slow; ctx.answers.length = 0;
  ctx.CURRENT = ava; ctx.answers.push({ status: 200, body: { offered: true, on: false } }); await ctx.paintFollowRow(ava);
  // A save that lands after the panel has moved to another agent leaves that agent's switch and words alone.
  let late; ctx.answers.push({ status: 200, body: { offered: true, on: true } });
  ctx.fetch = async (u, o) => { await new Promise((ok) => { late = ok; }); return slow(u, o); };
  const away = btn.onclick();
  ctx.CURRENT = card('bo'); msg.textContent = 'bo\'s own words';
  late(); await away; ctx.fetch = slow; ctx.CURRENT = ava;
  assert.equal(msg.textContent, 'bo\'s own words', 'the late save did not write on the other agent\'s panel');
  assert.equal(btn.attrs['aria-checked'], 'false', 'nor move its switch');
  assert.equal(btn.attrs['aria-disabled'], undefined, 'saved: busy mark gone');
  assert.equal(btn.attrs['aria-checked'], 'false');
  ctx.answers.push({ status: 200, body: { offered: true, on: true } }); await btn.onclick();
  ctx.answers.push({ status: 409, body: { error: 'nothing to choose' } });
  await btn.onclick();
  assert.equal(msg.textContent, 'Not saved: nothing to choose.');
  const net = ctx.fetch; ctx.fetch = async () => { throw new TypeError('Failed to fetch'); };
  await btn.onclick();
  assert.equal(msg.textContent, 'Not saved: the choice could not be saved.', 'a network failure gets plain words, never the browser\'s');
  ctx.fetch = net; ctx.answers.push({ status: 200, body: null });
  await btn.onclick();
  assert.equal(msg.textContent, 'Not saved: the choice could not be saved.', 'an unreadable answer is not taken as saved');
  assert.equal(btn.attrs['aria-disabled'], undefined, 'and the switch is usable again');
  assert.equal(btn.attrs['aria-checked'], 'true', 'a refusal leaves the switch as it was');
  const codex = card('cody');
  assert.equal(codex.runner, 'codex', 'fixture: the Codex card says so');
  ctx.CURRENT = codex; ctx.answers.push({ status: 200, body: { offered: true, on: false } });   // offered, so only the runner rule can hide it
  await ctx.paintFollowRow(codex);
  assert.equal(row.hidden, true, 'a Codex agent never gets the switch');
  ctx.answers.length = 0;
  ctx.CURRENT = card('bo'); ctx.answers.push({ status: 200, body: { offered: true, on: true } });
  await ctx.paintFollowRow(ava);
  assert.equal(row.hidden, true, 'the panel moved to another agent while the read was out: not drawn');

  // Two paints for the same agent: the older answer arrives last and must not draw over the newer one.
  ctx.CURRENT = ava;
  const gates = []; const plain = ctx.fetch;
  ctx.fetch = async (u, o) => { await new Promise((ok) => gates.push(ok)); return plain(u, o); };
  ctx.answers.push({ status: 200, body: { offered: true, on: true } }, { status: 200, body: { offered: true, on: false } });
  const older = ctx.paintFollowRow(ava), newer = ctx.paintFollowRow(ava);
  await new Promise((ok) => setImmediate(ok));
  gates[1](); await newer;
  assert.equal(row.hidden, false, 'the newer paint drew');
  const drawn = btn.attrs['aria-checked'];
  gates[0](); await older;
  assert.equal(btn.attrs['aria-checked'], drawn, 'the older answer, arriving last, did not redraw');
  ctx.fetch = plain;

  // A save in flight survives a redraw of the same agent: still busy, and a press sends nothing.
  ctx.answers.length = 0;
  let free; ctx.answers.push({ status: 200, body: { offered: true, on: true } });
  ctx.fetch = async (u, o) => { if (o && o.method === 'POST') await new Promise((ok) => { free = ok; }); return plain(u, o); };
  const saving = btn.onclick();
  ctx.answers.push({ status: 200, body: { offered: true, on: false } });
  await ctx.paintFollowRow(ava);
  assert.equal(btn.attrs['aria-disabled'], 'true', 'redrawn mid-save: still busy');
  assert.equal(msg.textContent, 'Saving…', 'and still says so');
  const sent = ctx.posts.length; await btn.onclick();
  assert.equal(ctx.posts.length, sent, 'a press on the redrawn switch while saving sends nothing');
  free(); await saving; ctx.fetch = plain;
  assert.equal(btn.attrs['aria-disabled'], undefined, 'the save finished: usable again');

  // Redrawing the agent already shown keeps its switch and its words while the read is out, and after a failed read.
  ctx.answers.length = 0;
  assert.equal(row.hidden, false, 'fixture: shown');
  msg.textContent = 'Saved. This agent uses your own Claude Code from its next start.';
  let hold; ctx.fetch = async (u, o) => { await new Promise((ok) => { hold = ok; }); return plain(u, o); };
  ctx.answers.push({ status: 500, body: null });
  const again = ctx.paintFollowRow(ava);
  assert.equal(row.hidden, false, 'same agent redrawn: the switch does not vanish while the read is out');
  assert.match(msg.textContent, /^Saved\./, 'nor do its words');
  hold(); await again; ctx.fetch = plain;
  assert.equal(row.hidden, false, 'a failed read leaves the shown switch as it was');
  assert.match(msg.textContent, /^Saved\./);
  ctx.answers.push({ status: 200, body: { offered: false, on: false } }); await ctx.paintFollowRow(ava);
  assert.equal(row.hidden, true, 'CONTROL: an answer that it is no longer offered hides it');
  assert.equal(msg.textContent, 'Saved. This agent uses your own Claude Code from its next start.', 'fixture: the words were untouched until then');
  // Another agent, read failing, is never shown with the last one's switch.
  ctx.answers.push({ status: 200, body: { offered: true, on: true } }); await ctx.paintFollowRow(ava);
  ctx.CURRENT = bo; ctx.answers.push({ status: 500, body: null }); await ctx.paintFollowRow(bo);
  assert.equal(row.hidden, true, 'a different agent whose read failed is hidden');
  assert.equal(msg.textContent, '', 'and carries no words from the last agent');
});

test('#10781 4a: the real removal keeps the choice, so Put back brings the agent back as it was', { skip: HOLD_OFFERED }, () => {
  hold(true);
  born('rem');
  assert.equal(held.setFollow('rem', true), true);
  const out = require('./engine/remove').remove('rem', { force: true });
  assert.ok(out && out.ok !== false, 'fixture: the removal ran: ' + JSON.stringify(out));
  assert.equal(held.read('rem'), null, 'CONTROL: the removal did run heldclaude\'s forget (the record is gone)');
  assert.equal(held.follows('rem'), true, 'the choice is still there for Put back');
  const gone = require('./engine/delete-leftover').del('rem', { unchecked: true, platform: 'darwin', typed: 'rem' });
  assert.ok(gone && gone.outcome !== 'refused', 'fixture: Delete what is left ran: ' + JSON.stringify(gone));
  assert.equal(held.follows('rem'), false, 'deleting what is left clears the choice');
});

test('#10781 4a: a new agent that takes a name does not inherit an old choice for it', { skip: HOLD_OFFERED }, async () => {
  hold(true);
  assert.equal(held.setFollow('neo', true), true, 'a choice left under the name (its old agent gone outside Kosmos)');
  assert.equal(held.setFollow('kept', true), true);
  const out = await create.createAgent({ name: 'neo', role: 'ea' });
  assert.ok(create.readJob('neo'), 'fixture: the agent was made: ' + JSON.stringify(out && (out.outcome || out.because)));
  assert.equal(held.follows('neo'), false, 'the new agent starts with no choice');
  assert.equal(held.follows('kept'), true, 'CONTROL: another name\'s choice is untouched');
});

test('#10781 4a: a save that fails is a 500; another website\'s read is refused; a world session\'s name is not an agent here', { skip: HOLD_OFFERED }, async () => {
  hold(true);
  born('wes');
  fs.rmSync(nodePath.join(R, 'follow.json'), { force: true });   // left by an earlier test
  fs.mkdirSync(nodePath.join(R, 'follow.json'), { recursive: true });   // a folder where the file goes: the save fails
  try {
    const p = await post('wes', { on: true });
    assert.equal(p.status, 500);
    assert.match(p.body.error, /could not be saved/);
  } finally { fs.rmSync(nodePath.join(R, 'follow.json'), { recursive: true, force: true }); }
  assert.equal((await post('wes', { on: true })).status, 200, 'CONTROL: with the folder gone the same save works');
  const r = await fetch(base + '/api/agent/wes/claude-follow', { headers: { 'sec-fetch-site': 'cross-site' } });
  assert.equal(r.status, 403, 'another website cannot read it');
  const world = await get('wes+blue');
  assert.equal(world.status, 200);
  assert.deepEqual(world.body, { offered: false, on: false }, 'the switch is on the agent\'s own panel, not a world session\'s');
  assert.equal((await post('wes+blue', { on: true })).status, 404, 'and a world session cannot set it');
});

test('#10781 4a: the switch starts hidden, as a labelled and described switch with a status line', () => {
  const html = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
  const row = html.match(/<div class="setrow" id="d-follow-row"[^>]*>/);
  assert.ok(row, 'the row is in the page');
  assert.match(row[0], /\shidden[\s>]/, 'hidden until the board says it is offered, so no board shows it today');
  const btn = html.match(/<button[^>]*id="d-follow-toggle"[^>]*>/);
  assert.ok(btn && /role="switch"/.test(btn[0]) && /aria-labelledby="d-follow-label"/.test(btn[0]) && /aria-describedby="d-follow-hint"/.test(btn[0]), 'a named, described switch');
  assert.match(html, /<p[^>]*id="d-follow-hint"/, 'its description exists');
  assert.match(html, /<p[^>]*id="d-follow-msg"[^>]*role="status"/, 'its status line is announced');
  assert.match(html, /await paintModelPicker\(CURRENT\); \} catch \{[^}]*\}\n\s*try \{ if \(CURRENT && CURRENT\.sessionName === forAgent\) await paintFollowRow\(CURRENT\);/, 'a provider switch redraws the switch beside the model picker, so it follows the new runner');
});
