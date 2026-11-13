'use strict';
/**
 * kosmos#8484: a setup guide Kosmos already made is adopted, never made a second time.
 *
 * The seeded flag was the only thing that said a guide exists. With it missing (its write failed, or the board
 * stopped between the create and the write), the seed found "Josh" taken and made "Josh AI" beside it. These pin:
 * - a healthy guide (marker, startup job) with no flag is adopted and no create is asked;
 * - a guide whose marker was never written is recognised by its NEWEST birth line, if that line is the guide's and its
 *   id matches the profile; then the marker is written;
 * - a person's own later agent under the name, or a line whose id does not match, adopts nothing;
 * - a guide with no startup job gets no flag and no second guide;
 * - a guide under the fallback name is found too.
 * The job is asked through a seam (create.hasJob is the platform's own look), so every arm runs on every platform.
 *
 *   node --test engine/setup-assistant.adopt-8484.test.js
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-guide-adopt-8484-')));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_HOME = path.join(SANDBOX, 'home');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
// Dry run (read when create loads): the real create in part 3's tests must never write an agent.
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/nonexistent/claude';
fs.mkdirSync(process.env.AGENT_WORKFORCE_WORKERS, { recursive: true });

const test = require('node:test');
const assert = require('node:assert/strict');
const sa = require('./setup-assistant');
const create = require('./create');
const store = require('./store');
const instructions = require('./instructions');

test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));

const CONNECTED = () => true;
/* As create answers: a name whose folder is already there is refused as taken (the sentence ensureGuide matches). */
const created = (calls) => (opts) => {
  calls.push(opts.name);
  const slug = create.slugFor(opts.name);
  if (fs.existsSync(path.dirname(instructions.fileFor(slug)))) return { outcome: create.OUTCOME.REFUSED, because: `there is already an agent called ${slug}.` };
  return { outcome: create.OUTCOME.CREATED, name: slug };
};
const guideBirth = (slug, id, extra = {}) => ({ at: new Date().toISOString(), name: slug, slug, role: sa.SETUP_ROLE_KEY,
  createdBy: sa.GUIDE_CREATED_BY, purpose: 'default Kosmos setup guide, AI (auto-created when a model was connected)',
  outcome: create.OUTCOME.CREATED, id, ...extra });
const ownBirth = (slug, id) => ({ at: new Date().toISOString(), name: slug, slug, role: 'general', createdBy: null, purpose: null,
  outcome: create.OUTCOME.CREATED, id });

/* An agent folder and profile under `shown`; marked as the guide when asked. Returns { slug, dir, id }. */
function agent(shown, { marked = false } = {}) {
  const slug = create.slugFor(shown);
  const dir = path.dirname(instructions.fileFor(slug));
  assert.ok(dir.startsWith(SANDBOX + path.sep), `the folder resolved outside the sandbox: ${dir}`);
  fs.mkdirSync(dir, { recursive: true });
  store.writeProfile(slug, { displayName: shown });
  if (marked) fs.writeFileSync(path.join(dir, sa.GUIDE_MARKER), `${slug}\n`);
  return { slug, dir, id: store.readProfile(slug).id };
}
function clean() {
  fs.rmSync(sa.flagPath(), { force: true });
  for (const shown of [sa.GUIDE_NAME, sa.GUIDE_FALLBACK_NAME]) {
    const slug = create.slugFor(shown);
    fs.rmSync(path.dirname(instructions.fileFor(slug)), { recursive: true, force: true });
    fs.rmSync(store.profilePath(slug), { force: true });
  }
  sa.resetEnsureGuideForTests();
}
test.beforeEach(clean);

const seed = (createAgent, deps) => sa.seedSetupAssistant({ createAgent, hasConnectedAccount: CONNECTED, deps });

test('kosmos#8484: a healthy guide with no seeded flag is adopted, and no second guide is made', () => {
  const g = agent(sa.GUIDE_NAME, { marked: true });
  const calls = [];
  const r = seed(created(calls), { hasJob: () => true, birthLog: () => [] });
  assert.equal(r.seeded, true, r.reason || '');
  assert.equal(r.adopted, true);
  assert.equal(r.name, g.slug);
  assert.deepEqual(calls, [], 'a create was asked beside a guide that is already there');
  // CONTROL: with no guide there, the same call creates one.
  clean();
  const made = [];
  const c = seed(created(made), { hasJob: () => true, birthLog: () => [] });
  assert.equal(c.seeded, true);
  assert.equal(c.adopted, undefined);
  assert.deepEqual(made, [sa.GUIDE_NAME], 'CONTROL: no guide on disk did not create one');
});

test('kosmos#8484: ensureGuide writes the flag for an adopted guide, naming it and no provider', async () => {
  const g = agent(sa.GUIDE_NAME, { marked: true });
  fs.writeFileSync(sa.armPath(), '{}\n');
  try {
    const calls = [];
    const deps = { enabled: true, settings: {}, listFor: (mod) => (mod === './accounts' ? [{ dir: '/h/.claude', isDefault: true }] : []),
      connectable: async () => ({ ok: true }), liveDefault: async () => true, hasJob: () => true, birthLog: () => [] };
    const r = await sa.ensureGuide({ createAgent: created(calls), deps });
    assert.equal(r.seeded, true, r.reason || '');
    assert.deepEqual(calls, []);
    const rec = JSON.parse(fs.readFileSync(sa.flagPath(), 'utf8'));
    assert.equal(rec.name, g.slug);
    assert.equal(rec.adopted, true);
    assert.equal('provider' in rec, false, 'an adopted guide was recorded as running on the model that happened to be listed');
    assert.equal(sa.guideName(), g.slug);
  } finally { fs.rmSync(sa.armPath(), { force: true }); }
});

test('kosmos#8484: a guide whose marker was never written is recognised by its newest birth line, and the marker is written', () => {
  const g = agent(sa.GUIDE_NAME);
  assert.equal(sa.isGuideFolder(g.slug), false, 'fixture: the marker is already there');
  const calls = [];
  const r = seed(created(calls), { hasJob: () => true, birthLog: () => [guideBirth(g.slug, g.id)] });
  assert.equal(r.seeded, true, r.reason || '');
  assert.equal(r.adopted, true);
  assert.deepEqual(calls, []);
  assert.equal(sa.isGuideFolder(g.slug), true, 'the adopted guide was left without its marker');
});

test('kosmos#8484: only the newest birth line counts, so a person\'s own later agent under the name stays theirs', () => {
  const g = agent(sa.GUIDE_NAME);
  const calls = [];
  const lines = [guideBirth(g.slug, 'old-guide-id'), ownBirth(g.slug, g.id)];
  const r = seed(created(calls), { hasJob: () => true, birthLog: () => lines });
  assert.equal(r.adopted, undefined, 'the person\'s own Josh was adopted as the guide');
  assert.equal(sa.isGuideFolder(g.slug), false, 'the person\'s own folder was marked as the guide');
  assert.deepEqual(calls, [sa.GUIDE_NAME, sa.GUIDE_FALLBACK_NAME], 'the seed did not go on to the create, which refuses the held name and moves to the fallback');
  // A refused line after the guide's does not hide it: nothing was made by a refusal.
  clean();
  const g2 = agent(sa.GUIDE_NAME);
  const refusedLater = { ...ownBirth(g2.slug, null), outcome: create.OUTCOME.REFUSED };
  const r2 = seed(created([]), { hasJob: () => true, birthLog: () => [guideBirth(g2.slug, g2.id), refusedLater] });
  assert.equal(r2.adopted, true, 'a refused create after the guide hid the guide');
});

test('kosmos#8484: a birth line whose id is not the profile\'s adopts nothing (a torn line or a reused folder)', () => {
  const g = agent(sa.GUIDE_NAME);
  for (const [why, line] of [['another id', guideBirth(g.slug, 'not-this-agent')], ['no id', guideBirth(g.slug, null)],
    ['partial, which carries no id', guideBirth(g.slug, null, { outcome: create.OUTCOME.PARTIAL })]]) {
    const calls = [];
    const r = seed(created(calls), { hasJob: () => true, birthLog: () => [line] });
    assert.equal(r.adopted, undefined, `${why}: adopted`);
    assert.equal(sa.isGuideFolder(g.slug), false, `${why}: marked`);
    fs.rmSync(sa.flagPath(), { force: true });
  }
  // CONTROL: the same line with the profile's id adopts.
  assert.equal(seed(created([]), { hasJob: () => true, birthLog: () => [guideBirth(g.slug, g.id)] }).adopted, true);
});

test('kosmos#8484: a guide with no startup job gets no flag and no second guide, and ensureGuide asks no other model', async () => {
  agent(sa.GUIDE_NAME, { marked: true });
  const calls = [];
  const r = seed(created(calls), { hasJob: () => false, birthLog: () => [] });
  assert.equal(r.seeded, false);
  assert.match(r.reason, /has no startup job, so it cannot run/);
  assert.deepEqual(calls, [], 'a second guide was made beside one with no job');
  assert.equal(sa.setupAssistantSeeded(), false);
  // A job that cannot be looked at (hasJob throws) is not a job either.
  assert.equal(seed(created(calls), { hasJob: () => { throw new Error('unreadable'); }, birthLog: () => [] }).seeded, false);
  assert.deepEqual(calls, []);
  fs.writeFileSync(sa.armPath(), '{}\n');
  try {
    let checks = 0;
    const deps = { enabled: true, settings: {}, hasJob: () => false, birthLog: () => [],
      listFor: (mod) => ({ './accounts': [{ dir: '/h/.claude', isDefault: true }], './openaiaccounts': [{ dir: '/h/.codex', isDefault: false }] }[mod] || []),
      connectable: async () => { checks += 1; return { ok: true }; }, liveDefault: async () => true };
    const e = await sa.ensureGuide({ createAgent: created(calls), deps });
    assert.equal(e.seeded, false);
    assert.equal(checks, 1, 'a guide without a job went on to live-check the next model');
    assert.equal(sa.setupAssistantSeeded(), false, 'the flag was written for a guide that cannot run');
    assert.deepEqual(calls, []);
  } finally { fs.rmSync(sa.armPath(), { force: true }); }
});

test('kosmos#8484: a guide under the fallback name is found before any create', () => {
  agent(sa.GUIDE_NAME);   // the person's own Josh: no marker, no guide birth
  const g = agent(sa.GUIDE_FALLBACK_NAME, { marked: true });
  const calls = [];
  const r = seed(created(calls), { hasJob: () => true, birthLog: () => [] });
  assert.equal(r.adopted, true, r.reason || '');
  assert.equal(r.name, g.slug);
  assert.deepEqual(calls, [], 'a create was asked while the guide stood under the fallback name');
});

test('kosmos#8484: a marker with no folder behind it, or no folder at all, is not a guide', () => {
  assert.equal(sa.existingGuide(sa.GUIDE_NAME, { hasJob: () => true, birthLog: () => [] }), null);
  const g = agent(sa.GUIDE_NAME, { marked: true });
  assert.deepEqual(sa.existingGuide(sa.GUIDE_NAME, { hasJob: () => true, birthLog: () => [] }), { name: g.slug, job: true }, 'CONTROL');
});

/* Part 3: a guide name held by a leftover. These use create's REAL refusal (dry run, nothing is written), so a change
   to create's wording that the page sentence depends on turns them red rather than passing on a copied string. */
const realCreate = (calls) => (opts) => { calls.push(opts.name); return create.createAgent(opts); };

test('kosmos#8484: a guide name held by a leftover folder says how to free it, never "try again", and asks no other model', async () => {
  const slug = create.slugFor(sa.GUIDE_NAME);
  fs.mkdirSync(create.workerDir(slug), { recursive: true });   // a folder with no marker, no profile and no birth line
  try {
    const calls = [];
    const r = seed(realCreate(calls), { hasJob: () => false, birthLog: () => [] });
    assert.equal(r.seeded, false);
    assert.deepEqual(calls, [sa.GUIDE_NAME], 'a leftover folder moved the seed on to the fallback name (behaviour this card leaves alone)');
    assert.match(r.because || '', /^Kosmos did not set up the Kosmos Guide, because the name Josh is in use\. There is already a folder for an agent called Josh\./);
    assert.match(r.because, /To free it, delete what was left of it, from its page under Agents or from "Show removed agents" at the bottom of the Agents tab, which frees the name\. Then choose Set it up now\.$/);
    assert.doesNotMatch(r.because, /Pick another name|try again in a moment|—/i);
    fs.writeFileSync(sa.armPath(), '{}\n');
    let checks = 0;
    const deps = { enabled: true, settings: {}, hasJob: () => false, birthLog: () => [],
      listFor: (mod) => ({ './accounts': [{ dir: '/h/.claude', isDefault: true }], './openaiaccounts': [{ dir: '/h/.codex', isDefault: false }] }[mod] || []),
      connectable: async () => { checks += 1; return { ok: true }; }, liveDefault: async () => true };
    const e = await sa.ensureGuide({ createAgent: realCreate([]), deps, explicit: true });
    assert.equal(e.state, 'refused');
    assert.equal(e.because, r.because, 'ensureGuide dropped the sentence');
    assert.equal(checks, 1, 'a held name went on to live-check the next model');
  } finally { fs.rmSync(create.workerDir(slug), { recursive: true, force: true }); fs.rmSync(sa.armPath(), { force: true }); }
});

test('kosmos#8484: a guide name held by a job with no folder says so in create\'s own platform words', () => {
  const slug = create.slugFor(sa.GUIDE_NAME);
  const job = process.platform === 'linux' ? require('./linuxjob').unitPath(slug) : create.plistPath(slug);
  fs.mkdirSync(path.dirname(job), { recursive: true });
  fs.writeFileSync(job, process.platform === 'linux' ? '[Unit]\n' : '<plist/>');
  try {
    const r = seed(realCreate([]), { hasJob: () => true, birthLog: () => [] });
    if (process.platform === 'win32') return;   // create reads a plist path there; the Windows rule is #8466's
    assert.match(r.because || '', /^Kosmos did not set up the Kosmos Guide, because the name Josh is in use\. Something called Josh is still set to start on this computer, though there is no folder for it\. To free it, /);
    assert.match(r.because, / Then choose Set it up now\.$/);
    assert.doesNotMatch(r.because, /Pick another name/);
  } finally { fs.rmSync(job, { force: true }); }
});

test('kosmos#8484: any other refusal keeps its old wording (no sentence), so the page still says what it said', () => {
  const r = seed(refusedWith('we could not find Claude Code on this computer'), { hasJob: () => true, birthLog: () => [] });
  assert.equal(r.seeded, false);
  assert.equal('because' in r, false, 'a refusal that clears by itself was given a "free the name" sentence');
  assert.equal(sa.heldSentenceForTests('Josh', 'there is already an agent called Josh.'), null, 'CONTROL: a real agent holding the name is names-taken, not this');
});
function refusedWith(because) { return () => ({ outcome: create.OUTCOME.REFUSED, because }); }
