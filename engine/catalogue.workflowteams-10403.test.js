'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10403 (Splinter's catalogue hold, 12-07): the catalogue publishes a team with a workflow under its own key,
 * "workflowTeams", never in "teams", because boards before the marketplace list "teams" to every user. This board
 * lists those teams only while the person's marketplace switch is on. Switch OFF (kosmos marketplace off) must list
 * exactly what an older board lists and show no workflow team anywhere. Never set is ON (kosmos#11111).
 *
 *   node --test engine/catalogue.workflowteams-10403.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'catalogue-wfteams-'));
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'LaunchAgents');
process.env.AGENT_WORKFORCE_HOME = path.join(SANDBOX, 'home');
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'support');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.on('exit', () => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });
delete process.env.KOSMOS_CATALOGUE_BASE;

const catalogue = require('./catalogue');
const teamseed = require('./teamseed');
const sw = require('./marketplaceswitch');
const { FIXTURE } = require('../test-support/catalogue-fixture');
require('../test-support/data-root-sandbox').assertSandboxedDataRoot(SANDBOX, [require('./store').ROOT]);

const BASE = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
const WF = { promise: 'Your bills paid on time.', setup: [{ key: 'ledger', ask: 'Which accounting system do you use?' }] };
const wfTeam = (from, key, extra = {}) => ({ ...structuredClone(from), key, label: from.label + ' Workflow', workflow: structuredClone(WF), ...extra });

/** Sign a catalogue built from the fixture with `edit` applied, and make this board hold it. */
async function hold(edit) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  catalogue.useKeyForTest(publicKey.export({ type: 'spki', format: 'pem' }));
  fs.rmSync(path.dirname(catalogue.cacheFile()), { recursive: true, force: true });
  const c = structuredClone(BASE);
  c.serial = catalogue.MIN_SERIAL + 1;
  edit(c);
  const body = JSON.stringify(c, null, 2) + '\n';
  const sig = crypto.sign(null, Buffer.from(body), privateKey).toString('base64');
  const st = await catalogue.refresh({ fetcher: async (url) => new Response(url.endsWith('.sig') ? sig : body, { status: 200 }) });
  assert.equal(st.loaded, true, st.error);
  return c;
}
const listed = () => { const r = teamseed.list(); assert.ok(r.ok, r.because); return r.teams.map((t) => t.key).sort(); };
const switchTo = (on) => { if (on === null) fs.rmSync(sw.FILE, { force: true }); else assert.ok(sw.setOn(on).ok); };

test('#10403: switch OFF: exactly the "teams" an older board lists, and no workflow team anywhere', async () => {
  const c = await hold((x) => { x.workflowTeams = [wfTeam(x.teams[0], 'bills-paid')]; });
  const plain = c.teams.map((t) => t.key).sort();
  {
    switchTo(false);
    assert.deepEqual(listed(), plain, 'the Team step lists exactly "teams"');
    assert.deepEqual(catalogue.teams().map((t) => t.key).sort(), plain);
    assert.equal(catalogue.team('bills-paid'), null, 'a workflow team cannot be read by key');
    assert.ok(teamseed.detail('bills-paid').notFound, 'nor shown on the confirm screen');
    assert.match(catalogue.memberProblem('bills-paid', 'lead'), /no prebuilt team/, 'nor made');
    assert.equal(catalogue.status().teams, plain.length);
  }
});

test('#10403 #11111: switch ON (and never set): the workflow teams are listed with their workflow, and OFF again takes them away', async () => {
  const c = await hold((x) => { x.workflowTeams = [wfTeam(x.teams[0], 'bills-paid', { workflow: { ...WF, featured: true } })]; });
  switchTo(null);
  assert.deepEqual(listed(), [...c.teams.map((t) => t.key), 'bills-paid'].sort(), 'never set lists the workflow teams');
  switchTo(true);
  assert.deepEqual(listed(), [...c.teams.map((t) => t.key), 'bills-paid'].sort());
  const t = teamseed.list().teams.find((x) => x.key === 'bills-paid');
  assert.equal(t.workflow.featured, true);
  assert.equal(t.workflow.promise, WF.promise);
  assert.ok(teamseed.detail('bills-paid').ok);
  assert.equal(catalogue.memberProblem('bills-paid', 'lead'), null, 'a workflow team can be made while the switch is on');
  switchTo(false);
  assert.ok(!listed().includes('bills-paid'));
});

test('#10403: a bad workflow team is dropped alone; the catalogue and every other team stay', async () => {
  const c = await hold((x) => {
    const incomplete = wfTeam(x.teams[0], 'no-lead'); incomplete.members = incomplete.members.filter((m) => m.reportsTo !== null);
    x.workflowTeams = [
      wfTeam(x.teams[0], 'good-one'),
      incomplete,
      wfTeam(x.teams[0], 'marked', { purpose: 'Says {{SECRET}} here.' }),
      wfTeam(x.teams[0], 'commented', { blurb: 'Hides <!-- kosmos:begin --> a block.' }),
      wfTeam(x.teams[0], x.teams[1].key),   // reuses a key from "teams"
      wfTeam(x.teams[0], 'good-one'),       // reuses a key from "workflowTeams"
    ];
  });
  switchTo(true);
  assert.deepEqual(listed(), [...c.teams.map((t) => t.key), 'good-one'].sort());
  assert.equal(catalogue.team(c.teams[1].key).label, c.teams[1].label, 'a reused key never replaces the team in "teams"');
});

test('#10403: a catalogue whose workflowTeams is not a list is still held, with no workflow team', async () => {
  const c = await hold((x) => { x.workflowTeams = { 'bills-paid': wfTeam(x.teams[0], 'bills-paid') }; });
  switchTo(true);
  assert.deepEqual(listed(), c.teams.map((t) => t.key).sort());
});

test('#10403 CONTROL: a workflow team inside "teams" (the catalogue before the split) is listed even with the switch off', async () => {
  // The check above can see a workflow team: this is exactly what the older catalogue did to every board.
  await hold((x) => { x.teams.push(wfTeam(x.teams[0], 'bills-paid')); });
  switchTo(false);
  assert.ok(listed().includes('bills-paid'));
});
