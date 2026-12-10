'use strict';
/**
 * kosmos#10611 slice 1 (Josh 12-09 15:07: a click on his Mac should land where he talks to an agent OR a project): the
 * Mac app's page posts Kosmos's own notice for each project post, needs-you item and ready work the board lists for it
 * (`macNotices`, server.macproj-10611.test.js), and a click opens the project's room or the agent.
 *
 * Guarded here, from the page's own code:
 *   - the first reading after a load only records; each id new since is one notice, once;
 *   - the target a click hands back: "project:<id>" for a project post, "needs:<session>" or "ready:<session>",
 *     never the bare session a direct message's notice uses (the app names its notice and its "shown" by that string),
 *     and one prefix per kind, so an agent's ready notice does not replace its needs-you one;
 *   - a poll with no list (an older board) keeps the ids, so nothing is told twice when the list returns;
 *   - what the page tells the app: the phone's kind, the target, the name, whether it is on screen, never words;
 *   - which ring: needs-you and ready under the Sounds switch and Do Not Disturb; a post only where the page's own pop
 *     does not (the open room, or a room below "all"), so one post rings once;
 *   - the click: a project target opens that project's room (held until the projects have loaded), an archived or
 *     unknown project opens nothing, an agent target opens the agent (also when the board named it by its file key);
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
  assert.deepEqual(second.fresh, [{ kind: 'needs_you', target: 'needs:bo', agent: 'Bo', projectId: '' }]);
  // CONTROL: the same list again tells nothing.
  assert.deepEqual(fresh(second.next, [POST, ASK]).fresh, []);
});

test('#10611: the click target: the project for a post, one prefix per agent kind, never a bare session', () => {
  const r = fresh(new Set(), [POST, ASK, READY, row('asked:2', 'needs_you', { session: null, projectId: 'p-x' })]);
  assert.deepEqual(r.fresh.map((f) => f.target), ['project:p-spring', 'needs:bo', 'ready:gil', 'project:p-x']);
  // An agent's needs-you and ready differ, so one notice cannot replace the other (the app names a notice by its target).
  const both = fresh(new Set(), [row('asked:9', 'needs_you'), row('built:9', 'ready')]).fresh.map((f) => f.target);
  assert.notEqual(both[0], both[1]);
});

test('#10611: a direct message, an unknown kind or a row with nowhere to go is not a notice here', () => {
  const r = fresh(new Set(), [row('reply:1', 'replied'), row('x:1', 'other'), row('asked:3', 'needs_you', { session: null }), { kind: 'posted' }, null,
    row('post:9', 'posted')]);   // the last: a room post whose room the board could not read back (no projectId)
  assert.deepEqual(r.fresh, []);
});

test('#10611: every target stays within the 200 characters the app accepts', () => {
  const long = 'x'.repeat(200);
  const r = fresh(new Set(), [row('a:1', 'needs_you', { session: long }), row('p:1', 'posted', { projectId: long })]);
  for (const f of r.fresh) assert.ok(f.target.length <= 200, f.target.length);
  const swiftCap = SWIFT.match(/static func macNoticeSessionOK\(_ s: String\) -> Bool \{\s*!s\.isEmpty && s\.count <= (\d+)/);
  assert.ok(swiftCap && Number(swiftCap[1]) === 200, 'the app\'s limit is still 200 (main.swift macNoticeSessionOK)');
});

test('#10611: a poll with no list keeps the ids, so nothing is told twice when it comes back', () => {
  const seen = fresh(null, [POST]).next;
  const gap = fresh(seen, undefined);
  assert.equal(gap.next, seen);
  assert.deepEqual(gap.fresh, []);
  assert.deepEqual(fresh(gap.next, [POST]).fresh, [], 'CONTROL: the same post after the gap is not new');
});

/* macNoticeTell with a stand-in for the app's handler. */
const TELL_FNS = ['macNoticeRises', 'macNoticeTell', 'macNoticeOnScreen', 'macNoticeRings', 'macNoticeNew', 'macNoticeTargetOnScreen',
  'macNoticeAgentOf', 'macNoticeListRings'];
const TELL_ARGS = ['window', 'CURRENT', 'MAC_NOTICE', 'URL_TAB', 'document', 'soundMasterOn', 'soundIsQuietedByDnd', 'PJ_CURRENT', 'PJ_VIEW',
  'LAST', 'pjById', 'projectSoundOn', 'pjNotifyLevel'];
function tellWith(ids, notices, { tab = 'projects', pj = null, view = 'one', sound = true, dnd = false, level = 'all', roomSound = true,
  projects = { 'p-spring': { id: 'p-spring' } }, panelHidden = false, pageHidden = false, roomHidden = false, adding = false, confirming = false } = {}) {
  const sent = [];
  const window = { webkit: { messageHandlers: { kosmosNotify: { postMessage: (m) => sent.push(m) } } } };
  const els = { 'panel-projects': panelHidden, 'pj-one-view': roomHidden, 'pj-add-view': !adding, 'pj-one-confirm': !confirming };
  const doc = { hidden: pageHidden, getElementById: (id) => (id in els ? { hidden: els[id] } : null) };
  const state = { seen: null, ids };
  new Function(...TELL_ARGS, page.liftAll(SCRIPT, TELL_FNS) + '\nreturn macNoticeTell;')(window, null, state, tab, doc, () => sound, () => dnd,
    pj, view, [], (id) => projects[id] || null, () => roomSound, () => level)([], notices);
  return { sent, state };
}

test('#10611: the page tells the app the kind, the target, the name, whether it is on screen and whether it rings; never words', () => {
  const { sent } = tellWith(new Set(), [POST, ASK]);
  assert.deepEqual(sent, [
    { kind: 'posted', session: 'project:p-spring', agent: 'Mara', open: false, ring: false },
    { kind: 'needs_you', session: 'needs:bo', agent: 'Bo', open: false, ring: true },
  ]);
});

test('#10611: needs-you and ready ring (nothing in the page does), under the Sounds switch and Do Not Disturb', () => {
  const ringOf = (opts) => tellWith(new Set(), [ASK, READY], opts).sent.map((m) => m.ring);
  assert.deepEqual(ringOf({}), [true, true]);
  assert.deepEqual(ringOf({ sound: false }), [false, false], 'Sounds off');
  assert.deepEqual(ringOf({ dnd: true }), [false, false], 'Do Not Disturb');
  const inProject = [{ ...ASK, projectId: 'p-spring' }, { ...READY, projectId: 'p-spring' }];
  assert.deepEqual(tellWith(new Set(), inProject, { roomSound: false }).sent.map((m) => m.ring), [false, false], 'their project\'s own sound off');
  assert.deepEqual(tellWith(new Set(), inProject).sent.map((m) => m.ring), [true, true], 'CONTROL: its sound on');
});

test('#10611: a post is silent only where the page\'s projects poll runs and rings it itself', () => {
  const ringOf = (opts) => tellWith(new Set(), [POST], opts).sent[0].ring;
  assert.equal(ringOf({}), false, 'a room at "all", not open, projects showing: the page rings for it');
  assert.equal(ringOf({ panelHidden: true }), true, 'projects panel hidden: the page\'s projects poll is not running');
  assert.equal(ringOf({ pageHidden: true }), true, 'the window hidden: nothing in the page polls');
  assert.equal(ringOf({ adding: true }), true, 'a project being added: the projects poll pauses');
  assert.equal(ringOf({ confirming: true }), true, 'a removal being confirmed: the projects poll pauses');
  assert.equal(ringOf({ pj: 'p-spring' }), true, 'the open room, which the page leaves out');
  assert.equal(ringOf({ level: 'mentions' }), true, 'a room below "all", whose posts the page does not ring for');
  assert.equal(ringOf({ level: 'mentions', roomSound: false }), false, 'the room\'s sound switched off');
  assert.equal(ringOf({ pj: 'p-spring', sound: false }), false, 'Sounds off');
  assert.equal(ringOf({ projects: {} }), true, 'a project this page does not know (its pop has no count for it)');
  assert.equal(ringOf({ projects: {}, roomSound: false }), false, 'unknown, with its sound switched off');
});

test('#10611: a project post is "open" only while that project\'s room is the one on screen', () => {
  const openOf = (opts) => tellWith(new Set(), [POST], opts).sent[0].open;
  assert.equal(openOf({ pj: 'p-spring' }), true);
  assert.equal(openOf({ pj: 'p-other' }), false, 'another project');
  assert.equal(openOf({ pj: 'p-spring', view: 'list' }), false, 'the projects list, not the room');
  assert.equal(openOf({ pj: 'p-spring', view: 'settings' }), false, 'its settings, not the room');
  assert.equal(openOf({ pj: 'p-spring', view: 'task' }), false, 'one of its tasks, not the room');
  assert.equal(openOf({ pj: 'p-spring', panelHidden: true }), false, 'the projects panel hidden (another tab)');
  assert.equal(openOf({ pj: 'p-spring', tab: 'agents' }), true, 'the side-by-side layout: the room beside the agents, URL_TAB still agents');
  assert.equal(openOf({ pj: 'p-spring', tab: 'agents', roomHidden: true }), false, 'side by side, with Settings, Tasks or an agent over the room');
});

test('#10611: the poll hands the board\'s list to macNoticeTell', () => {
  assert.match(SCRIPT, /try \{ macNoticeTell\(data\.agents, data\.macNotices, data\.macReplied\); \}/);
});

/* The click. A real card from the fleet (fixture discipline), whose session the agent target names. */
// MIXED: a session the board's file key (store.safeKey) would spell differently (a stranger's pane keeps its own name).
const [BO, MIXED] = fleet.install([fleet.agent('bo', { state: 'idle' }), fleet.agent('Bo.Smith', { state: 'idle', ours: false })]).agents;
function clickWith(target, { loaded = true, projects = { 'p-spring': { id: 'p-spring' } }, last = [BO], pendingOpen = null } = {}) {
  const did = [];
  const MAC_NOTICE = { pendingOpen };
  let PJ_CURRENT = null;
  const fn = new Function('LAST', 'openDetail', 'MAC_NOTICE', 'PJ_LOADED_ONCE', 'loadProjects', 'pjById', 'showTab', 'openProject', 'getPj',
    page.lift(SCRIPT, 'macNoticeAgentOf') + '\n' + page.lift(SCRIPT, 'kosmosOpenFromNotice').replace(/PJ_CURRENT === id/g, 'getPj() === id') + '\nreturn kosmosOpenFromNotice;')(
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

test('#10611: a click asked again before the projects load keeps the first click\'s time', () => {
  const r = clickWith('project:p-spring', { loaded: false, pendingOpen: { session: 'project:p-spring', at: 5 } });
  assert.equal(r.pending.at, 5);
  assert.notEqual(clickWith('project:p-spring', { loaded: false, pendingOpen: { session: 'project:other', at: 5 } }).pending.at, 5,
    'CONTROL: another target starts its own hold');
});

test('#10611: before the projects have loaded the click is held, and the projects are asked for', async () => {
  const r = clickWith('project:p-spring', { loaded: false });
  assert.equal(r.ok, false);
  assert.equal(r.pending.session, 'project:p-spring');
  assert.deepEqual(r.did, [], 'nothing opened yet');
  await new Promise((res) => setImmediate(res));   // the read is asked for after this turn (Promise.resolve().then)
  assert.deepEqual(r.did, ['load']);
});

test('#10611: an archived project opens nothing; an unknown one is read for once more, then dropped', async () => {
  const old = clickWith('project:p-old', { projects: { 'p-old': { id: 'p-old', archived: true } } });
  assert.deepEqual(old.did, []);
  assert.equal(old.pending, null);
  const first = clickWith('project:p-gone');
  assert.deepEqual(first.did, []);
  assert.equal(first.pending && first.pending.reread, true, 'held for one more read');
  assert.equal(first.pending.read, false, 'not read yet');
  await new Promise((res) => setImmediate(res));
  assert.deepEqual(first.did, ['load']);
  assert.equal(first.pending.read, true, 'marked once that read has landed');
  const again = clickWith('project:p-gone', { pendingOpen: first.pending });
  assert.deepEqual(again.did, [], 'still unknown after the read: nothing opens');
  assert.equal(again.pending, null, 'and nothing stays held');
  // CONTROL: the read brought it, so the second try opens it.
  assert.deepEqual(clickWith('project:p-new', { projects: { 'p-new': { id: 'p-new' } }, pendingOpen: { session: 'project:p-new', at: 1, reread: true } }).did,
    ['tab:projects', 'project:p-new']);
});

test('#10611: a second click while the extra projects read is still out keeps waiting for it', () => {
  const r = clickWith('project:p-gone', { pendingOpen: { session: 'project:p-gone', at: 1, reread: true, read: false } });
  assert.deepEqual(r.did, []);
  assert.ok(r.pending && r.pending.reread && r.pending.read === false, 'still held, for the same read');
});

test('#10611: the same push twice in one list is one notice', () => {
  assert.equal(fresh(new Set(), [ASK, ASK]).fresh.length, 1);
});

test('#10611: an agent target opens that agent, as a direct message\'s does', () => {
  assert.deepEqual(clickWith('needs:' + BO.sessionName).did, ['detail:' + BO.sessionName]);
  assert.deepEqual(clickWith('ready:' + BO.sessionName).did, ['detail:' + BO.sessionName]);
  assert.deepEqual(clickWith(BO.sessionName).did, ['detail:' + BO.sessionName], 'CONTROL: the direct message\'s bare session is unchanged');
});

test('#10611: an agent the board named by its file key (lower case, a-z 0-9 _ - only) still opens', () => {
  const fileKey = MIXED.sessionName.toLowerCase().replace(/[^a-z0-9_-]/g, '');
  assert.notEqual(fileKey, MIXED.sessionName, 'CONTROL: the fixture really is spelled differently by the file key');
  assert.deepEqual(clickWith('needs:' + fileKey, { last: [MIXED] }).did, ['detail:' + MIXED.sessionName]);
  // CONTROL: a key that is no agent's is held, not opened.
  const r = clickWith('needs:nobody', { last: [MIXED] });
  assert.deepEqual(r.did, []);
  assert.equal(r.pending.session, 'needs:nobody');
});

/* A held click, released: macNoticeOpenPending on the next poll, as the page runs it. */
function releaseWith(target, { last = [], loaded = false, held = {} } = {}) {
  const did = [];
  const MAC_NOTICE = { pendingOpen: { session: target, at: Date.now(), ...held } };
  const fn = new Function('LAST', 'openDetail', 'MAC_NOTICE', 'PJ_LOADED_ONCE', 'loadProjects', 'pjById', 'showTab', 'openProject', 'PJ_CURRENT',
    page.liftAll(SCRIPT, ['macNoticeAgentOf', 'kosmosOpenFromNotice', 'macNoticeOpenPending']) + '\nreturn macNoticeOpenPending;')(
    last, (s) => did.push('detail:' + s), MAC_NOTICE, loaded, () => Promise.resolve(), (id) => ({ id }), (t) => did.push('tab:' + t),
    (id) => did.push('project:' + id), null);
  fn();
  return { did, pending: MAC_NOTICE.pendingOpen };
}

test('#10611: a held click opens once what it waits for has arrived, and not before', () => {
  assert.deepEqual(releaseWith('project:p-spring').did, [], 'CONTROL: projects not loaded yet');
  assert.deepEqual(releaseWith('project:p-spring', { loaded: true }).did, ['tab:projects', 'project:p-spring']);
  assert.deepEqual(releaseWith('project:p-new', { loaded: true, held: { reread: true, read: false } }).did, [],
    'a click waiting for one more projects read does not retry before that read lands');
  assert.deepEqual(releaseWith('project:p-new', { loaded: true, held: { reread: true, read: true } }).did, ['tab:projects', 'project:p-new']);
  assert.deepEqual(releaseWith('needs:' + BO.sessionName).did, [], 'CONTROL: the roster has not the agent yet');
  assert.deepEqual(releaseWith('needs:' + BO.sessionName, { last: [BO] }).did, ['detail:' + BO.sessionName]);
});

test('#10611: Settings says the switch covers project posts and needs-you too, and the label and its spoken name agree', () => {
  const label = PAGE.match(/<div><b>(Notify me on this computer[^<]*)<\/b>/);
  const aria = PAGE.match(/id="mn-toggle" role="switch" aria-label="([^"]*)"/);
  assert.ok(label && aria, 'the Settings row is where this test looks for it');
  assert.equal(aria[1], label[1]);
  assert.match(label[1], /project/);
  assert.match(PAGE, /Clicking one opens that conversation or project here/);
  assert.doesNotMatch(PAGE, /Each rings once/, 'no promise the sound rule cannot keep');
  // kosmos#10618 slice 2: the kinds follow the switches under What Kosmos notifies you about, not the phone, and the hint says so.
  assert.match(PAGE, /Kosmos shows a notification for each kind you turn on below, under What Kosmos notifies you about/);
  assert.doesNotMatch(PAGE, /while your phone gets notifications from Kosmos/);
});

test('#10611: the app accepts these kinds and words them as the phone does', () => {
  assert.match(SWIFT, /"needs_you": "needs you", "posted": "posted",\s*"ready": "has work ready for you"/);
});
