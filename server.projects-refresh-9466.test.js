'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9466: a standing rule changed in the "Your projects" section reaches an agent that was already on a project, at
 * the next board start. Measured on 0.8.37 before this: the newest rule was in 0 of 10 agents' files. The boot arm runs
 * the REAL server as a child (as server.dmfiles-refresh-3614.test.js does); the rest call projects.refreshBlocks.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const SB = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-projblock-9466-'));
const ENV = {
  AGENT_WORKFORCE_DATA: path.join(SB, 'data'),
  AGENT_WORKFORCE_WORKERS: path.join(SB, 'workers'),
  AGENT_WORKFORCE_LAUNCH: path.join(SB, 'launch'),
  AGENT_WORKFORCE_PROJECTS: path.join(SB, 'projects'),
  AGENT_WORKFORCE_TMUX_BIN: path.join(__dirname, 'test-support', 'fake-tmux.sh'),
  AGENT_WORKFORCE_FAKE_PANES: path.join(SB, 'panes.txt'),
  AGENT_WORKFORCE_DRY_RUN: '1',
};
Object.assign(process.env, ENV);
for (const d of ['data', 'workers', 'launch', 'projects']) fs.mkdirSync(path.join(SB, d), { recursive: true });

const fleet = require('./test-support/fleet');
const { runUntilBanner } = require('./test-support/board-child');
const instructions = require('./engine/instructions');
const projects = require('./engine/projects');

const PROSE = '# I am an agent\n\nSome prose of its own that must survive every write.\n';
const RULE = 'If you only review on a project, make that the whole role';
/* Real roster rows, from the fake tmux: never a row built by hand. */
const rosterOf = (spec) => fleet.install([spec]).roster;
test.after(() => fleet.restore());
const fileOf = (n) => path.join(SB, 'workers', n, 'CLAUDE.md');
const wroteBy = (n) => instructions.wroteBy(n, fs.statSync(fileOf(n)).mtimeMs);
const read = (n) => fs.readFileSync(fileOf(n), 'utf8');
function agent(n) {
  fs.mkdirSync(path.dirname(fileOf(n)), { recursive: true });
  fs.writeFileSync(fileOf(n), PROSE);
  return rosterOf(fleet.agent(n));
}
/* Made through the product, so the section is the one it writes; then one line is taken out, as an older build's was. */
function onProject(n, name) {
  const roster = agent(n);
  const made = projects.create({ name }, roster);
  projects.addAgent(made.id, n, roster, { via: 'screen' });
  assert.equal(projects.syncAgent(n, roster).state, projects.TOLD.TOLD, 'precondition: the product wrote the section');
  assert.ok(read(n).includes(RULE), 'precondition: the current section carries the rule this file takes out');
  return { roster, made };
}
function without(n, needle) {
  const before = read(n);
  const after = before.split('\n').filter((l) => !l.includes(needle)).join('\n');
  assert.notEqual(after, before, 'precondition: the line was there to take out');
  fs.writeFileSync(fileOf(n), after);
  return after;
}

test('#9466: a section written with older rules is brought current, owes a re-read, and says the true reason', () => {
  const { roster } = onProject('pp-old', 'Older rules');
  const whole = read('pp-old');
  without('pp-old', RULE);
  const got = projects.refreshBlocks(roster);
  assert.equal(read('pp-old'), whole, 'the section reads as the product writes it today, and nothing else moved');
  assert.deepEqual(got, [{ agent: 'pp-old', state: projects.TOLD.TOLD, because: null, wrote: true, changed: true }]);
  assert.deepEqual(wroteBy('pp-old'), { who: 'kosmos', because: projects.WROTE_WHY.refreshed }, 'not "Kosmos put it on ...": nothing joined; and not quiet');
});

test('#9466: a current section is not written, and owes nothing', () => {
  const { roster } = onProject('pp-cur', 'Current rules');
  const at = fs.statSync(fileOf('pp-cur')).mtimeMs;
  const got = projects.refreshBlocks(roster);
  assert.deepEqual(got.map((g) => [g.wrote, g.changed]), [[false, false]]);
  assert.equal(fs.statSync(fileOf('pp-cur')).mtimeMs, at);
});

test('#9466: a refresh writes the section and nothing else (a drifted colleagues block is left to its own writers)', () => {
  const { roster } = onProject('pp-coll', 'Colleagues');
  const mm = require('./engine/messages');
  const drifted = mm.START + '\nolder words about colleagues\n' + mm.END;
  fs.writeFileSync(fileOf('pp-coll'), read('pp-coll') + '\n' + drifted + '\n');
  assert.equal(projects.refreshBlocks(roster)[0].wrote, false);
  const whole = read('pp-coll');
  assert.ok(whole.includes(drifted), 'nothing about its projects changed, so nothing is written');
  without('pp-coll', RULE);
  assert.equal(projects.refreshBlocks(roster)[0].wrote, true);
  assert.equal(read('pp-coll'), whole, 'the section is current and the drifted block is as it was');
  projects.syncAgent('pp-coll', roster);
  assert.equal(read('pp-coll').includes(drifted), false, 'control: a membership write does heal it');
});

test('#9466: a project not in the section yet is left to the retry, which announces it', () => {
  const { roster } = onProject('pp-fail', 'Listed');
  const other = projects.create({ name: 'Not yet listed' }, roster);
  projects.addAgent(other.id, 'pp-fail', roster, { via: 'screen' });
  const old = without('pp-fail', RULE);
  assert.equal(projects.refreshBlocks(roster)[0].wrote, false);
  assert.equal(read('pp-fail'), old);
  assert.deepEqual(projects.syncAgent('pp-fail', roster).added, [other.id], 'the retry still finds it new, so it types its line');
  without('pp-fail', RULE);
  assert.equal(projects.refreshBlocks(roster)[0].wrote, true, 'control: with both listed it is refreshed');
});

test('#9466: an older-format section, whose projects cannot be read, is refreshed', () => {
  const { roster } = onProject('pp-fmt', 'Older format');
  const whole = read('pp-fmt');
  without('pp-fmt', 'your message');
  const store = path.join(require('./engine/store').ROOT, 'projects.json');
  const kept = fs.readFileSync(store, 'utf8');
  const old = read('pp-fmt');
  fs.writeFileSync(store, JSON.stringify(JSON.parse(kept).map((p) => (p.told && p.told['pp-fmt'] ? { ...p, told: { 'pp-fmt': { state: projects.TOLD.COULD_NOT } } } : p))));
  assert.equal(projects.refreshBlocks(roster)[0].wrote, false, 'a write known to have failed is left to the retry here too');
  assert.equal(read('pp-fmt'), old);
  fs.writeFileSync(store, kept);
  assert.equal(projects.refreshBlocks(roster)[0].wrote, true);
  assert.equal(read('pp-fmt'), whole);
});

test('#9466: a changed project line alone is brought current and owes no re-read', () => {
  const { roster } = onProject('pp-line', 'Older line');
  const whole = read('pp-line');
  without('pp-line', 'A task for yourself:');
  const got = projects.refreshBlocks(roster);
  assert.equal(read('pp-line'), whole);
  assert.deepEqual(got.map((g) => [g.wrote, g.changed]), [[true, false]]);
  assert.deepEqual(wroteBy('pp-line'), { who: 'kosmos', because: projects.WROTE_WHY.refreshed }, 'no session can be dated here, so it is not quiet');
});

test('#9466: quiet only when no rule changed and nothing else is waiting', () => {
  const S = instructions.STALENESS;
  assert.equal(projects.refreshIsQuiet(false, { state: S.CURRENT }), true);
  assert.equal(projects.refreshIsQuiet(false, { state: S.TOLD }), true);
  assert.equal(projects.refreshIsQuiet(false, null), false, 'cannot tell');
  assert.equal(projects.refreshIsQuiet(false, { state: S.UNKNOWN }), false, 'cannot tell: a waiting edit could be hidden');
  assert.equal(projects.refreshIsQuiet(false, { state: S.STALE, wroteBy: { who: 'kosmos', quiet: true } }), true, 'an earlier quiet refresh is not waiting');
  assert.equal(projects.refreshIsQuiet(true, { state: S.STALE, wroteBy: { who: 'kosmos', quiet: true } }), false);
  assert.equal(projects.refreshIsQuiet(true, { state: S.CURRENT }), false, 'a changed rule is owed a re-read, and shows');
  assert.equal(projects.refreshIsQuiet(false, { state: S.STALE }), false, 'a quiet write would hide the change already waiting');
});

test('#9466: a change already waiting is not hidden by a quiet write; one the agent was told of is not waiting', () => {
  const { roster } = onProject('pp-wait', 'Waiting');
  const real = instructions.staleness;
  const asked = [];
  const quietWith = (verdict, line = 'A task for yourself:') => {
    without('pp-wait', line);
    instructions.staleness = (name, seen, session) => { asked.push([name, session]); return verdict; };
    try { assert.equal(projects.refreshBlocks(roster)[0].wrote, true); } finally { instructions.staleness = real; }
    return wroteBy('pp-wait').quiet === true;
  };
  const S = instructions.STALENESS;
  const longAgo = new Date(Date.now() - 3600e3).toISOString();
  assert.equal(quietWith({ state: S.STALE, editedAt: longAgo, wroteBy: null }), false, 'a person\'s edit still waits');
  assert.equal(quietWith({ state: S.STALE, editedAt: longAgo, wroteBy: { who: 'kosmos' } }), true, 'it was told on its screen after that edit');
  assert.equal(quietWith({ state: S.CURRENT }), true, 'control: nothing waits');
  assert.equal(quietWith({ state: S.CURRENT }, RULE), false, 'a changed rule is never quiet');
  const store = path.join(require('./engine/store').ROOT, 'projects.json');
  const kept = fs.readFileSync(store, 'utf8');
  fs.writeFileSync(store, JSON.stringify(JSON.parse(kept).map((p) => (p.told && p.told['pp-wait'] ? { ...p, told: { 'pp-wait': { state: projects.TOLD.COULD_NOT } } } : p))));
  assert.equal(quietWith({ state: S.CURRENT }), false, 'a write known to have failed may carry news: never quiet');
  fs.writeFileSync(store, kept);
  assert.deepEqual(asked, Array(4).fill(['pp-wait', 'pp-wait-discord']), 'dated from its own session, as the board dates it');
});

test('#9466 and #6180: taken off its last project after a quiet refresh is still quiet', () => {
  const { roster, made } = onProject('pp-off', 'Last one');
  const real = instructions.staleness;
  const started = Date.now() - 3600e3;   // a running agent: every edit below is after its start
  instructions.staleness = (n) => ({ ...instructions.compare(fs.statSync(fileOf(n)).mtimeMs, started),
    editedAt: new Date(fs.statSync(fileOf(n)).mtimeMs).toISOString(), wroteBy: wroteBy(n) });
  try {
    /* The joining is long over: the agent has read its section, so nothing waits when the refresh comes. */
    const current = instructions.staleness;
    without('pp-off', 'A task for yourself:');
    instructions.staleness = () => ({ state: instructions.STALENESS.CURRENT });
    projects.refreshBlocks(roster);
    assert.equal(wroteBy('pp-off').quiet, true, 'precondition: the refresh was quiet');
    instructions.staleness = current;
    assert.equal(instructions.staleness('pp-off').state, instructions.STALENESS.STALE, 'precondition: and reads stale until the next start');
    projects.removeAgent(made.id, 'pp-off', roster, { via: 'screen' });
    projects.syncAgent('pp-off', roster);
    assert.deepEqual(wroteBy('pp-off'), { who: 'kosmos', because: projects.WROTE_WHY.off, quiet: true });
  } finally { instructions.staleness = real; }
});

test('#9466: line ends a Windows editor changed are not a changed rule', () => {
  const { roster } = onProject('pp-crlf', 'Line ends');
  fs.writeFileSync(fileOf('pp-crlf'), read('pp-crlf').replace(/\n/g, '\r\n'));
  assert.deepEqual(projects.refreshBlocks(roster).map((g) => [g.wrote, g.changed]), [[true, false]]);
  fs.writeFileSync(fileOf('pp-crlf'), without('pp-crlf', RULE).replace(/\n/g, '\r\n'));
  assert.deepEqual(projects.refreshBlocks(roster).map((g) => [g.wrote, g.changed]), [[true, true]], 'control: a rule missing there is still one');
});

test('#9466: never added and never taken out: no section, or no project read, leaves the file alone', () => {
  const { roster, made } = onProject('pp-none', 'Section removed');
  fs.writeFileSync(fileOf('pp-none'), PROSE);
  const got = projects.refreshBlocks(roster);
  assert.equal(read('pp-none'), PROSE, 'a section somebody took out is not put back by a board start');
  assert.deepEqual(got.map((g) => [g.state, g.wrote, g.changed]), [[projects.TOLD.TOLD, false, false]]);

  const noIds = path.join(require('./engine/store').ROOT, 'projects.json');
  const withIds = fs.readFileSync(noIds, 'utf8');
  fs.writeFileSync(noIds, JSON.stringify(JSON.parse(withIds).map(({ id, ...rest }) => rest)));
  projects.refreshBlocks(roster);
  assert.equal(read('pp-none'), PROSE, 'nor for a record with no id, which lists nothing and so reads as all listed');
  fs.writeFileSync(noIds, withIds);

  projects.syncAgent('pp-none', roster);
  const old = without('pp-none', RULE);
  const store = path.join(require('./engine/store').ROOT, 'projects.json');
  assert.ok(fs.existsSync(store), 'precondition: the store this arm empties is the one the product reads');
  const kept = fs.readFileSync(store);
  try {
    fs.writeFileSync(store, '[]');
    assert.deepEqual(projects.refreshBlocks(roster), [], 'no project, nothing to bring current');
    assert.equal(read('pp-none'), old, 'and the section it has is not taken out');
    fs.writeFileSync(store, 'not json');
    assert.throws(() => projects.refreshBlocks(roster), /cannot make sense of it/);
    assert.equal(read('pp-none'), old);
  } finally { fs.writeFileSync(store, kept); }
  assert.equal(projects.refreshBlocks(roster)[0].wrote, true, 'control: with the store back, the same section is brought current');
  assert.ok(made.id);
});

test('#9466: a refresh refused (two sections in one file) says so and leaves the told record alone', () => {
  const { roster, made } = onProject('pp-stuck', 'Two sections');
  const store = path.join(require('./engine/store').ROOT, 'projects.json');
  const before = fs.readFileSync(store, 'utf8');
  fs.writeFileSync(fileOf('pp-stuck'), read('pp-stuck') + '\n' + read('pp-stuck'));
  const got = projects.refreshBlocks(roster);
  assert.equal(got[0].state, projects.TOLD.COULD_NOT);
  assert.match(got[0].because, /2 Kosmos project blocks/);
  assert.equal(fs.readFileSync(store, 'utf8'), before, 'the member row still says it was told');
  assert.ok(made.id);
});

test('#9466: an unreadable roster, or a window that is not our agent, is left alone', () => {
  onProject('pp-notours', 'Not ours');
  const old = without('pp-notours', RULE);
  assert.deepEqual(projects.refreshBlocks(null), []);
  assert.deepEqual(projects.refreshBlocks(rosterOf(fleet.stranger('pp-notours'))), []);
  assert.equal(read('pp-notours'), old);
});

test('#9466: a plain board start does it, and owes the running agent the re-read', async () => {
  onProject('pp-boot', 'Boot');
  const whole = read('pp-boot');
  without('pp-boot', RULE);
  fs.writeFileSync(ENV.AGENT_WORKFORCE_FAKE_PANES, fleet.line({ session: 'pp-boot-discord' }) + '\n');
  const child = spawn(process.execPath, [...require('./test-support/faketmux-win').childArgs(), path.join(__dirname, 'server.js')], {   // kosmos#8378
    env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const r = await runUntilBanner(child, { settleMs: 300 });
  assert.equal(r.dead, true, 'the board was still running, so deleting its sandbox now would race it');
  const block = (t) => t.slice(t.indexOf(projects.BLOCK_START), t.indexOf(projects.BLOCK_END));
  assert.ok(block(read('pp-boot')).includes(RULE), 'the rule reached the agent with nobody touching its projects');
  assert.equal(block(read('pp-boot')), block(whole));
  const owed = require('./engine/instructionreread').readOwedStrict();
  assert.ok(owed && owed['pp-boot'] && owed['pp-boot'].sections.includes('projects'), 'and it is owed the re-read: ' + JSON.stringify(owed));
});
