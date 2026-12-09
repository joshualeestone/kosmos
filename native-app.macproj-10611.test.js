'use strict';
/**
 * kosmos#10611 slice 1 (Josh 12-09 15:07: a click on his Mac should land where he talks to an agent OR a project): the
 * Mac app's page posts Kosmos's own notice for each project post, needs-you item and ready work the board lists for it
 * (`macNotices`, server.macproj-10611.test.js), and a click opens the project's room or the agent.
 *
 * Guarded here, from the page's own code:
 *   - the first reading after a load only records; each id new since is one notice, once;
 *   - the target a click hands back: "project:<id>" for a project post, "agent:<session>" for needs-you and ready,
 *     never the bare session a direct message's notice uses (the app names its notice and its "shown" by that string);
 *   - a poll with no list (an older board) keeps the ids, so nothing is told twice when the list returns;
 *   - what the page tells the app: the phone's kind, the target, the name, whether it is on screen, never words;
 *   - the click: a project target opens that project's room (held until the projects have loaded), an archived or
 *     unknown project opens nothing, an agent target opens the agent;
 *   - the app side accepts these kinds and words them as the phone does (main.swift macNoticeVerbs).
 *
 *   node --test native-app.macproj-10611.test.js
 */
require('./test-support/tmpscope');
process.env.AGENT_WORKFORCE_LAUNCH = require('node:path').join(require('node:os').tmpdir(), 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs (this file's own temp folder)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const nodePath = require('node:path');
const page = require('./test-support/page');
const fleet = require('./test-support/fleet');

const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = page.scriptOf(PAGE);
const SWIFT = fs.readFileSync(nodePath.join(__dirname, 'native-app', 'main.swift'), 'utf8');

const fresh = new Function(page.lift(SCRIPT, 'macNoticeNew') + '\nreturn macNoticeNew;')();
// Rows shaped as the board's list is (server.js / engine/phonenotify.js macNotices).
const row = (id, kind, extra = {}) => ({ id, kind, agent: 'Mara', session: 'mara', projectId: null, at: 1, ...extra });
const POST = row('post:1', 'posted', { projectId: 'p-spring' });
const ASK = row('asked:1', 'needs_you', { agent: 'Bo', session: 'bo' });
const READY = row('built:1', 'ready', { agent: 'Gil', session: 'gil' });

test('#10611: the first reading after a load only records; a new id is one notice, once', () => {
  const first = fresh(null, [POST]);
  assert.deepEqual(first.fresh, [], 'what the board listed before this page loaded is not told');
  const second = fresh(first.next, [POST, ASK]);
  assert.deepEqual(second.fresh, [{ kind: 'needs_you', target: 'agent:bo', agent: 'Bo' }]);
  // CONTROL: the same list again tells nothing.
  assert.deepEqual(fresh(second.next, [POST, ASK]).fresh, []);
});

test('#10611: the click target: the project for a post, "agent:" for needs-you and ready, never a bare session', () => {
  const r = fresh(new Set(), [POST, ASK, READY, row('asked:2', 'needs_you', { session: null, projectId: 'p-x' })]);
  assert.deepEqual(r.fresh.map((f) => f.target), ['project:p-spring', 'agent:bo', 'agent:gil', 'project:p-x']);
  for (const f of r.fresh) assert.ok(f.target.startsWith('project:') || f.target.startsWith('agent:'), f.target);
});

test('#10611: a direct message, an unknown kind or a row with nowhere to go is not a notice here', () => {
  const r = fresh(new Set(), [row('reply:1', 'replied'), row('x:1', 'other'), row('asked:3', 'needs_you', { session: null }), { kind: 'posted' }, null]);
  assert.deepEqual(r.fresh, []);
});

test('#10611: a poll with no list keeps the ids, so nothing is told twice when it comes back', () => {
  const seen = fresh(null, [POST]).next;
  const gap = fresh(seen, undefined);
  assert.equal(gap.next, seen);
  assert.deepEqual(gap.fresh, []);
  assert.deepEqual(fresh(gap.next, [POST]).fresh, [], 'CONTROL: the same post after the gap is not new');
});

/* macNoticeTell with a stand-in for the app's handler. */
const TELL_FNS = ['macNoticeRises', 'macNoticeTell', 'macNoticeOnScreen', 'macNoticeRings', 'macNoticeNew', 'macNoticeTargetOnScreen'];
const TELL_ARGS = ['window', 'CURRENT', 'MAC_NOTICE', 'URL_TAB', 'document', 'soundMasterOn', 'soundIsQuietedByDnd', 'PJ_CURRENT', 'PJ_VIEW'];
function tellWith(ids, notices, { tab = 'projects', pj = null, view = 'one' } = {}) {
  const sent = [];
  const window = { webkit: { messageHandlers: { kosmosNotify: { postMessage: (m) => sent.push(m) } } } };
  const doc = { getElementById: (id) => (id === 'panel-projects' ? { hidden: false } : null) };
  const state = { seen: null, ids };
  new Function(...TELL_ARGS, page.liftAll(SCRIPT, TELL_FNS) + '\nreturn macNoticeTell;')(window, null, state, tab, doc, () => true, () => false, pj, view)([], notices);
  return { sent, state };
}

test('#10611: the page tells the app the kind, the target, the name and whether it is on screen; never words, never a ring', () => {
  const { sent } = tellWith(new Set(), [POST, ASK]);
  assert.deepEqual(sent, [
    { kind: 'posted', session: 'project:p-spring', agent: 'Mara', open: false, ring: false },
    { kind: 'needs_you', session: 'agent:bo', agent: 'Bo', open: false, ring: false },
  ]);
});

test('#10611: a project post is "open" only while that project\'s room is the one on screen', () => {
  const openOf = (opts) => tellWith(new Set(), [POST], opts).sent[0].open;
  assert.equal(openOf({ pj: 'p-spring' }), true);
  assert.equal(openOf({ pj: 'p-other' }), false, 'another project');
  assert.equal(openOf({ pj: 'p-spring', view: 'list' }), false, 'the projects list, not the room');
  assert.equal(openOf({ pj: 'p-spring', tab: 'tasks' }), false, 'another tab');
});

test('#10611: the poll hands the board\'s list to macNoticeTell', () => {
  assert.match(SCRIPT, /try \{ macNoticeTell\(data\.agents, data\.macNotices\); \}/);
});

/* The click. A real card from the fleet (fixture discipline), whose session the agent target names. */
const [BO] = fleet.install([fleet.agent('bo', { state: 'idle' })]).agents;
function clickWith(target, { loaded = true, projects = { 'p-spring': { id: 'p-spring' } }, last = [BO] } = {}) {
  const did = [];
  const MAC_NOTICE = { pendingOpen: null };
  let PJ_CURRENT = null;
  const fn = new Function('LAST', 'openDetail', 'MAC_NOTICE', 'PJ_LOADED_ONCE', 'loadProjects', 'pjById', 'showTab', 'openProject', 'getPj',
    page.lift(SCRIPT, 'kosmosOpenFromNotice').replace(/PJ_CURRENT === id/g, 'getPj() === id') + '\nreturn kosmosOpenFromNotice;')(
    last, (s) => did.push('detail:' + s), MAC_NOTICE, loaded, () => { did.push('load'); return Promise.resolve(); },
    (id) => projects[id] || null, (t) => did.push('tab:' + t), (id) => { did.push('project:' + id); PJ_CURRENT = id; }, () => PJ_CURRENT);
  const ok = fn(target);
  return { ok, did, pending: MAC_NOTICE.pendingOpen };
}

test('#10611: a project target opens that project\'s room', () => {
  const r = clickWith('project:p-spring');
  assert.equal(r.ok, true);
  assert.deepEqual(r.did, ['tab:projects', 'project:p-spring']);
});

test('#10611: before the projects have loaded the click is held, and the projects are asked for', async () => {
  const r = clickWith('project:p-spring', { loaded: false });
  assert.equal(r.ok, false);
  assert.equal(r.pending.session, 'project:p-spring');
  assert.deepEqual(r.did, [], 'nothing opened yet');
  await new Promise((res) => setImmediate(res));   // the read is asked for after this turn (Promise.resolve().then)
  assert.deepEqual(r.did, ['load']);
});

test('#10611: an archived or unknown project opens nothing', () => {
  assert.deepEqual(clickWith('project:p-gone').did, []);
  assert.deepEqual(clickWith('project:p-old', { projects: { 'p-old': { id: 'p-old', archived: true } } }).did, []);
});

test('#10611: an agent target opens that agent, as a direct message\'s does', () => {
  assert.deepEqual(clickWith('agent:' + BO.sessionName).did, ['detail:' + BO.sessionName]);
  assert.deepEqual(clickWith(BO.sessionName).did, ['detail:' + BO.sessionName], 'CONTROL: the direct message\'s bare session is unchanged');
});

test('#10611: the app accepts these kinds and words them as the phone does', () => {
  assert.match(SWIFT, /"needs_you": "needs you", "posted": "posted",\s*"ready": "has work ready for you"/);
});
