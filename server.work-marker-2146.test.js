'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#2146: the /api/report route writes a WORK-ACTIVITY marker (activity.js
 * key 'working') ONLY for a `working` report -- never for idle/needs_you/etc.
 *
 * 🛑 THE DANGEROUS-ANSWER CONTROL (a review caught this). activeWhileWaiting's
 * heartbeat leg must read WORK, not mere life. If the route wrote the marker on
 * every report, the Stop hook's end-of-turn `report idle` would mark a
 * just-asked needs_you agent as "still working" one tick later. So the load-
 * bearing assertion here is that an IDLE report writes NO marker, and it is
 * checked with a control (a working report DOES) so the negative means something.
 *
 * Same sandbox posture as server.report-reply-loopback-1968.test.js: boot fully
 * sandboxed, then POST real reports over loopback.
 *
 *   node --test server.work-marker-2146.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-2146-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.on('exit', () => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

const { start, server } = require('./server');
const fleet = require('./test-support/fleet');
const activity = require('./engine/activity');
const messages = require('./engine/messages');

let base;
test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
});

// Resolve any from_pane to the given session, the seam the sibling report tests
// use (messages.setRunner), so a bare from_pane maps to the fixture agent.
function withAgent(name, fn) {
  const board = fleet.install([fleet.agent(name, { state: 'idle' })]);
  messages.setRunner(() => ({ ok: true, session: `${name}-discord` }));
  return Promise.resolve().then(fn).finally(() => { messages.setRunner(null); board.restore(); });
}

async function post(p, body) {
  const res = await fetch(base + p, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    redirect: 'manual',
  });
  const text = await res.text().catch(() => '');
  let json = {}; try { json = JSON.parse(text); } catch { /* {} */ }
  return { code: res.status, json, text };
}

test('a WORKING report writes the work-activity marker', async () => {
  await withAgent('wm-working', async () => {
    assert.equal(activity.read('wm-working', 'working').found, false, 'no marker before');
    const rep = await post('/api/report', { state: 'working', text: 'running a tool', from_pane: 'x', auto: true });
    assert.equal(rep.json.recorded, true, 'the working report recorded: ' + rep.text);
    assert.equal(activity.read('wm-working', 'working').found, true, 'a working report writes the marker');
  });
});

test('CONTROL: an IDLE report writes NO work-activity marker (the false-positive fix)', async () => {
  await withAgent('wm-idle', async () => {
    const rep = await post('/api/report', { state: 'idle', text: 'finished the turn', from_pane: 'x', auto: true });
    assert.equal(rep.json.recorded, true, 'the idle report recorded: ' + rep.text);
    assert.equal(activity.read('wm-idle', 'working').found, false, 'an idle report must NOT write a work marker -- else a finished-turn needs_you reads active');
  });
});

test('a needs_you report writes NO work-activity marker (so filing the ask cannot self-mark)', async () => {
  await withAgent('wm-ask', async () => {
    const rep = await post('/api/report', { state: 'needs_you', text: 'May I merge?', from_pane: 'x' });
    assert.equal(rep.json.recorded, true, 'the needs_you report recorded: ' + rep.text);
    assert.equal(activity.read('wm-ask', 'working').found, false, 'needs_you is not work');
  });
});

test('THE PANELESS PATH: a REFUSED auto-working over a standing needs_you STILL writes the marker', async () => {
  // This is the load-bearing reason the marker write sits BEFORE the
  // recorded-check. A refused auto-working is the ONLY alive+active signal a
  // paneless Windows/Codex agent has under a sticky needs_you. If a refactor
  // moved the write below the early-return, this test -- not a comment -- catches it.
  await withAgent('wm-refused', async () => {
    const ask = await post('/api/report', { state: 'needs_you', text: 'May I merge?', from_pane: 'x' });
    assert.equal(ask.json.recorded, true, 'the needs_you stands');
    assert.equal(activity.read('wm-refused', 'working').found, false, 'the ask wrote no work marker');
    // An auto-working report now: REFUSED (needs_you stands, #900) -- but it must
    // still mark, because the agent IS actively working while it waits.
    const work = await post('/api/report', { state: 'working', text: 'running a tool', from_pane: 'x', auto: true });
    assert.equal(work.json.recorded, false, 'the auto-working is refused over the standing needs_you');
    assert.equal(activity.read('wm-refused', 'working').found, true, 'but the work marker IS written -- the paneless coexistence signal survives the refusal');
  });
});

test('kosmos#11375: an automatic idle writes the turn-end mark, even refused over a standing question; an agent\'s own idle does not', async () => {
  await withAgent('wm-end', async () => {
    const own = await post('/api/report', { state: 'idle', text: 'resting', from_pane: 'x' });
    assert.equal(own.json.recorded, true, own.text);
    assert.equal(activity.read('wm-end', 'turnend').found, false, 'the agent said it itself, inside a turn');
    const ask = await post('/api/report', { state: 'needs_you', text: 'May I merge?', from_pane: 'x' });
    assert.equal(ask.json.recorded, true, 'the question stands');
    assert.equal(activity.read('wm-end', 'turnend').found, false, 'asking is not the end of a turn');
    const end = await post('/api/report', { state: 'idle', text: 'done', from_pane: 'x', auto: true });
    assert.equal(end.json.recorded, false, 'CONTROL: refused over the standing question');
    assert.equal(activity.read('wm-end', 'turnend').found, true);
  });
  await withAgent('wm-end2', async () => {
    const end = await post('/api/report', { state: 'idle', text: 'done', from_pane: 'x', auto: true });
    assert.equal(end.json.recorded, true, 'CONTROL: with nothing standing the idle is recorded: ' + end.text);
    assert.equal(activity.read('wm-end2', 'turnend').found, true, 'a recorded turn end writes the mark too');
  });
});

test.after(() => { try { server.close(); } catch { /* best effort */ } });

test('kosmos#8048: a hook tool report ("running <tool>") writes the tool marker; a prompt arriving ("answering a prompt") does not', async () => {
  await withAgent('wm-tool', async () => {
    const prompt = await post('/api/report', { state: 'working', text: 'answering a prompt', from_pane: 'x', auto: true });
    assert.equal(prompt.json.recorded, true, 'the prompt report recorded: ' + prompt.text);
    assert.equal(activity.read('wm-tool', 'working').found, true, 'CONTROL: the prompt report wrote the working marker');
    assert.equal(activity.read('wm-tool', 'tool').found, false, 'a prompt reaching an agent (one stopped at its limit gets them too) wrote the tool marker');
    const said = await post('/api/report', { state: 'working', text: 'running late on the review', from_pane: 'x' });
    assert.equal(said.json.recorded, true, 'the hand report recorded: ' + said.text);
    assert.equal(activity.read('wm-tool', 'tool').found, false, 'an agent\'s own words starting "running" (not the hook) wrote the tool marker');
    const tool = await post('/api/report', { state: 'working', text: 'running Bash', from_pane: 'x', auto: true });
    assert.equal(tool.json.recorded, true, 'the tool report recorded: ' + tool.text);
    assert.equal(activity.read('wm-tool', 'tool').found, true, 'the hook\'s PreToolUse report did not write the tool marker');
  });
});
