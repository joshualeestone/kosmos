'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#11282: a Kosmos made by a restore makes its own setup guide. The other computer's guide comes back as a folder
   with no startup job; it blocked a new one, and the list of restored agents does not offer it. The restored Kosmos here
   is a real one (createWorld, prepareRestoreWorld), and this process has it open, as a board does. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const BASE = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-guide-restored-11282-')));
Object.assign(process.env, { AGENT_WORKFORCE_DATA: BASE, AGENT_WORKFORCE_WORKERS: path.join(BASE, 'workers'), AGENT_WORKFORCE_PROJECTS: path.join(BASE, 'projects'),
  AGENT_WORKFORCE_HOME: path.join(BASE, 'home'), AGENT_WORKFORCE_LAUNCH: path.join(BASE, 'launch'), AGENT_WORKFORCE_CLAUDE_CONFIG: path.join(BASE, 'claude.json'),
  AGENT_WORKFORCE_DRY_RUN: '1', AGENT_WORKFORCE_CLAUDE_BIN: '/nonexistent/claude' });
const worlds = require('./worlds');
const baseRoot = path.join(BASE, 'Kosmos');
fs.mkdirSync(baseRoot, { recursive: true });
const made = require('./restoreworld').prepareRestoreWorld(baseRoot, { member: 'Sam' });
assert.equal(made.ok, true, made.because);
/* Open it as a board start does: made the active one, then the bootstrap before any other module, all loaded afresh. */
worlds.setActiveWorld(baseRoot, made.world.id);
for (const k of Object.keys(require.cache)) if (path.dirname(k) === __dirname && k !== __filename) delete require.cache[k];
require('./worldenv').bootstrapWorldEnv();
const sa = require('./setup-assistant');
const create = require('./create');
const store = require('./store');
const ra = require('./restoredagents');
const { RESTORED_MARK } = require('./restoreworld');
/* On Windows a test process never reads the real Task Scheduler (kosmos#10913), so it answers here that no task is there,
   as it does for a folder that came from a backup. */
const win32job = require('./win32job');
win32job.setRunner((args) => (args[0] === '/Query' ? { ok: false, out: 'ERROR: The system cannot find the file specified.' } : { ok: true, out: '' }));
test.after(() => win32job.setRunner(null));

const MARK = path.join(made.dir, RESTORED_MARK);
const slug = create.slugFor(sa.GUIDE_NAME);
const workers = process.env.AGENT_WORKFORCE_WORKERS;
const dir = path.join(workers, slug);
const aside = () => fs.readdirSync(made.dir).filter((n) => n.startsWith('old-guide-'));
const deps = (job = 'no') => ({ jobPresence: () => job, birthLog: () => [] });
/* As create answers: a folder already there is refused. */
const maker = (calls) => (o) => {
  const at = path.join(workers, create.slugFor(o.name));
  calls.push(o.name);
  if (fs.existsSync(at)) return { outcome: create.OUTCOME.REFUSED, because: `there is already a folder for an agent called ${o.name}.` };
  fs.mkdirSync(at);
  return { outcome: create.OUTCOME.CREATED, name: create.slugFor(o.name) };
};
function put({ marker = true } = {}) {
  for (const n of aside()) fs.rmSync(path.join(made.dir, n), { recursive: true, force: true });
  fs.rmSync(workers, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, 'Files'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), 'the old guide');
  fs.writeFileSync(path.join(dir, 'Files', 'list.txt'), 'made for the person');
  if (marker) fs.writeFileSync(path.join(dir, sa.GUIDE_MARKER), slug + '\n');
  fs.rmSync(sa.flagPath(), { force: true });
  fs.rmSync(store.profilePath(slug), { force: true });
  sa.resetEnsureGuideForTests();
}
const seed = (calls, job) => sa.seedSetupAssistant({ createAgent: maker(calls), hasConnectedAccount: () => true, deps: deps(job) });

test('the setup is what it claims: this process has the restored Kosmos open', () => {
  assert.equal(path.dirname(store.ROOT), made.dir);
  assert.equal(ra.isHere(), true);
});

test('#11282: the old guide is set aside, a new one is made under its name, and it has the old one\'s files', () => {
  put();
  const calls = [];
  const out = seed(calls);
  assert.deepEqual([out.seeded, out.name, calls], [true, slug, [sa.GUIDE_NAME]], JSON.stringify(out));
  assert.equal(fs.existsSync(path.join(dir, 'CLAUDE.md')), false, 'the new guide has a folder of its own');
  assert.equal(aside().length, 1);
  assert.equal(fs.readFileSync(path.join(made.dir, aside()[0], 'CLAUDE.md'), 'utf8'), 'the old guide');
  assert.equal(fs.readFileSync(path.join(dir, 'Files', 'list.txt'), 'utf8'), 'made for the person', 'its files are where the person sees them');
});

test('#11282: a guide refused after the move, and made by a later try, still gets the files', () => {
  put();
  const refused = sa.seedSetupAssistant({ createAgent: () => ({ outcome: create.OUTCOME.REFUSED, because: 'its runner is not installed' }), hasConnectedAccount: () => true, deps: deps() });
  assert.deepEqual([refused.seeded, aside().length], [false, 1], JSON.stringify(refused));
  assert.equal(seed([]).seeded, true);
  assert.equal(fs.readFileSync(path.join(dir, 'Files', 'list.txt'), 'utf8'), 'made for the person');
});

test('#11282: both guide names are freed, and a file is never put over one already there', () => {
  put();
  const second = path.join(workers, create.slugFor(sa.GUIDE_FALLBACK_NAME));
  fs.mkdirSync(path.join(second, 'Files'), { recursive: true });
  fs.writeFileSync(path.join(second, sa.GUIDE_MARKER), 'x\n');
  fs.writeFileSync(path.join(second, 'Files', 'list.txt'), 'the second one');
  fs.writeFileSync(path.join(second, 'Files', 'more.txt'), 'more');
  const calls = [];
  assert.equal(seed(calls).seeded, true);
  assert.deepEqual([calls, aside().length, fs.existsSync(second)], [[sa.GUIDE_NAME], 2, false]);
  const read = (n) => fs.readFileSync(path.join(dir, 'Files', n), 'utf8');
  const kept = aside().map((n) => path.join(made.dir, n, 'Files', 'list.txt')).filter((f) => fs.existsSync(f));
  assert.equal(kept.length, 1, 'the one not moved is still kept');
  assert.deepEqual([read('list.txt'), fs.readFileSync(kept[0], 'utf8')].sort(), ['made for the person', 'the second one']);
  assert.equal(read('more.txt'), 'more');
});

test('#11282: nothing moves until there is a model to run one on', async () => {
  put();
  fs.writeFileSync(sa.armPath(), '{}\n');
  const out = await sa.ensureGuide({ createAgent: () => assert.fail('asked to make one'), deps: { enabled: true, settings: {}, ...deps(), listFor: () => [] } });
  assert.equal(out.state, 'no-model', JSON.stringify(out));
  assert.deepEqual([fs.existsSync(dir), aside().length], [true, 0]);
});

test('#11282: it is left alone, and none is made, when it may be this Kosmos\'s own or anything about it is not certain', () => {
  const stays = (why, job) => {
    const calls = [];
    const out = seed(calls, job);
    assert.equal(out.seeded === true && !out.adopted, false, why + ': ' + JSON.stringify(out));
    assert.match(fs.readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8'), /^the old guide/, why);
    assert.deepEqual(aside(), [], why);
    return { out, calls };
  };
  put();
  store.writeProfile(slug, { displayName: sa.GUIDE_NAME, dir });
  assert.equal(stays('a guide this Kosmos has a record of', 'no').out.guideWithoutJob, slug);
  put();
  fs.writeFileSync(store.profilePath(slug), '{"displayName": "Jo');
  assert.equal(stays('a record of it that is damaged', 'no').out.guideWithoutJob, slug);
  put();
  assert.equal(stays('a guide with its startup job', 'yes').out.adopted, true);
  put();
  assert.equal(stays('a job that could not be looked at', 'unknown').out.guideUnchecked, slug);
  put({ marker: false });
  assert.match(stays('a person\'s own agent called Josh', 'no').out.because, /already a folder|is in use/);
  put();
  fs.renameSync(MARK, MARK + '.off');
  try { assert.equal(stays('a Kosmos no restore made', 'no').out.guideWithoutJob, slug); } finally { fs.renameSync(MARK + '.off', MARK); }
  if (process.platform === 'win32') return;   // a link there needs a right this user may not have
  put();
  fs.renameSync(MARK, MARK + '.off');
  fs.symlinkSync('/nowhere', MARK);
  try { assert.equal(ra.isHere(), true, 'premise: the start gate reads doubt as restored'); assert.equal(stays('a mark that is not certain', 'no').out.guideWithoutJob, slug); }
  finally { fs.unlinkSync(MARK); fs.renameSync(MARK + '.off', MARK); }
});

test('#11282: a folder that cannot be moved stops the seed with nothing made', { skip: process.platform === 'win32' || process.getuid() === 0 ? 'folder permissions do not stop this user' : false }, () => {
  put();
  fs.chmodSync(workers, 0o500);
  const calls = [];
  let out;
  try { out = seed(calls); } finally { fs.chmodSync(workers, 0o700); }
  assert.deepEqual([out.seeded, out.state, calls], [false, 'unclear', []]);
  assert.equal(seed(calls).seeded, true, 'the next try moves it');
});
