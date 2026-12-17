'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10085: Settings > Computer, "What does reach us". The list is words on a page, so this holds it to the source:
 * every file in engine/, and server.js, that names one of Kosmos's own addresses or a coordinator route is listed here
 * with the line of the box that covers what it sends, or why it needs none. A new one fails until somebody decides.
 * What it cannot see: a listed file that starts sending something more, and a sender outside engine/ and server.js.
 *
 *   node --test web.datalives-10085.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const HTML = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
const BOX = HTML.slice(HTML.indexOf('id="data-lives"'), HTML.indexOf('</section>', HTML.indexOf('id="data-lives"')));
// A line can be written twice, once for each version, in the group that is true there (render-datalives-10085.js checks which shows).
const LINES = [...new Set([...BOX.matchAll(/<li[^>]*><b>([^<]+)<\/b>/g)].map((m) => m[1]))];

const NOTHING = 'nothing: ';   // followed by why no line is needed
const OFF = 'off: ';           // followed by what turns it on; its line is due when it is on for people
const SEALED = 'sealed: ';     // followed by what it asks; its messages are the "pass through us sealed" sentence
const COVERS = {
  'engine/account-computers.js': 'Your Kosmos+ account.',
  'engine/agentevents.js': 'Reports for your company or family.',
  'engine/allowwait.js': NOTHING + 'reads a refusal, sends nothing',
  'engine/backupmemberkey.js': OFF + 'a company backup',
  'engine/backupupload.js': OFF + 'a company or a personal backup',
  'engine/catalogue.js': NOTHING + 'downloads the team list',
  'engine/communityblock.js': NOTHING + 'the words agents are given',
  'engine/communitysend.js': 'Community posts.',
  'engine/communitysite.js': 'Community posts.',
  'engine/communitystore.js': 'Community posts.',
  'engine/companycommunity.js': 'Community posts.',
  'engine/createdbeacon.js': 'A start signal.',
  'engine/enrolsign.js': NOTHING + 'the public key of a device an admin adds, and their signature',
  'engine/federation.js': 'Invites to a project.',
  'engine/fedmembers.js': SEALED + 'asks who is on a shared project and removes one, by id',
  'engine/fedseats.js': SEALED + 'asks which computers share a project',
  'engine/feedbacksend.js': 'Daily report.',
  'engine/feedpublish.js': 'Community posts.',
  'engine/gifs.js': 'GIF search.',
  'engine/handoverrecv.js': OFF + 'handing an agent to a colleague (KOSMOS_ORG_HANDOVER)',
  'engine/handoversend.js': OFF + 'handing an agent to a colleague (KOSMOS_ORG_HANDOVER)',
  'engine/handoversign.js': OFF + 'handing an agent to a colleague (KOSMOS_ORG_HANDOVER)',
  'engine/hostedguide.js': 'Help before your AI is connected.',
  'engine/invitestep.js': 'Your Kosmos+ account.',
  'engine/mac-standing.js': 'Connection check-ins.',
  'engine/machine.js': NOTHING + 'an address shown to the person',
  'engine/manifest-verify.js': NOTHING + 'reads a signed file',
  'engine/orgenroll.js': 'Reports for your company or family.',
  'engine/orgrollup.js': 'Reports for your company or family.',
  'engine/personalbackup.js': OFF + 'KOSMOS_PERSONAL_BACKUP',
  'engine/personalbackupkey.js': OFF + 'KOSMOS_PERSONAL_BACKUP',
  'engine/personalrestore.js': OFF + 'KOSMOS_PERSONAL_BACKUP',
  'engine/personalrestorejob.js': OFF + 'KOSMOS_PERSONAL_BACKUP',
  'engine/phonenotify.js': 'Phone notifications.',
  'engine/remote.js': 'Your Kosmos+ account.',
  'engine/roles.js': NOTHING + 'an address shown to the person',
  'engine/stepup.js': 'Your Kosmos+ account.',
  'engine/tokendoors.js': NOTHING + 'names Kosmos to another service',
  'engine/update.js': NOTHING + 'downloads the new version',
  'engine/updating.js': 'Connection check-ins.',
  'engine/win32apply.js': NOTHING + 'downloads the new version',
  'engine/win32uninstall.js': NOTHING + 'an address shown to the person',
  'server.js': NOTHING + 'calls the files above',
};

const OURS = /(?:installkosmos|kosmosplus|chaoskosmos)\.com|\/v1\/(?:mac|org|account)\//;

test('every file that names one of our addresses is tied to a line of the box, or says why it needs none', () => {
  const files = fs.readdirSync(path.join(__dirname, 'engine')).filter((f) => f.endsWith('.js') && !f.endsWith('.test.js')).map((f) => 'engine/' + f).concat('server.js');
  const found = files.filter((f) => OURS.test(fs.readFileSync(path.join(__dirname, f), 'utf8'))).sort();
  assert.ok(found.includes('engine/createdbeacon.js') && found.includes('engine/orgrollup.js'), 'the search finds neither kind it looks for');
  assert.deepEqual(found, Object.keys(COVERS).sort(), 'a file that names one of our addresses changed: decide which line of "What does reach us" covers what it sends');
});

test('every line of the box has a sender, and every sender a line', () => {
  const used = [...new Set(Object.values(COVERS).filter((v) => ![NOTHING, OFF, SEALED].some((p) => v.startsWith(p))))];
  // The count of agents is sent by createdbeacon.js too, under its own switch, so it has a line of its own. Every sender
  // shows our servers an internet address.
  assert.deepEqual([...LINES].sort(), used.concat('How many agents you have made.', 'Your internet address.').sort());
  assert.ok(Object.values(COVERS).some((v) => v.startsWith(SEALED)) && BOX.includes('pass through us sealed'));
});

test('the start signal and the count of agents: what is sent is what the box says', () => {
  const { payload } = require('./engine/createdbeacon');
  assert.deepEqual(Object.keys(payload(3)).filter((k) => k !== 'internal').sort(), ['count', 'guide', 'installId', 'os', 'version']);
  for (const w of ['random ID', 'Kosmos version', 'your system', 'country', 'how far setup got', 'The total so far, sent when', 'carries the same random ID', 'internet address', 'or updating']) assert.ok(BOX.includes(w), 'the box no longer says: ' + w);
});

test('the status report a connected computer sends holds no field the box has not been read against', () => {
  // remote-report.js names no address of ours, so the first test cannot see it.
  const src = fs.readFileSync(path.join(__dirname, 'engine', 'remote-report.js'), 'utf8');
  const listed = [...src.slice(src.indexOf('What it carries'), src.indexOf('*/')).matchAll(/^ \*   ([a-zA-Z]+)  +/gm)].map((m) => m[1]);
  assert.deepEqual(listed, ['on', 'tunnel', 'error', 'stateDir', 'macId', 'app', 'heal', 'appLast'], 'the report changed: read "Connection check-ins." against it');
});

test('a company or family report: what build() sends is what the line was read against', () => {
  const day = new Date().toISOString().slice(0, 10);
  const r = require('./engine/orgrollup').build({ agents: [{ name: 'A', provider: 'anthropic', model: 'claude-opus-5', state: 'working' }], projects: [{ name: 'P', agents: ['A'] }], usageByDay: { [day]: { 'claude-opus-5': { input_tokens: 1, output_tokens: 1 } } }, lastActive: day,
    policyVersion: 1, policyUsage: { used: 1, cap: 2, warn: false, over: false, month: day.slice(0, 7) }, projectUsage: { P: { [day]: { 'claude-opus-5': { input_tokens: 1, output_tokens: 1 } } } } });
  const body = r.body || r;
  assert.deepEqual(Object.keys(body.agents[0]).sort(), ['model', 'name', 'provider', 'status'], 'an agent in the report changed');
  assert.deepEqual(Object.keys(body.projects[0]).sort(), ['agents', 'name'], 'a project in the report changed');
  assert.deepEqual(Object.keys(body).sort(), ['agents', 'at', 'backup', 'lastActive', 'policyRefused', 'policyUsage', 'policyVersion', 'projectUsage', 'projects', 'reason', 'truncated', 'usage', 'usageWithheld', 'v', 'world'], 'the report itself changed');
  // Added after build(), by every sender of a report.
  const src = fs.readFileSync(path.join(__dirname, 'engine', 'orgenroll.js'), 'utf8');
  assert.deepEqual([...src.matchAll(/send: 'print', fields: \{ ([^}]*) \}/g)].map((m) => m[1]), ['computerPrint: p.print'], 'what goes beside a report changed');
  for (const w of ['a code that identifies this computer', 'last backed up', 'whether each agent is working', 'the models they use and how much', 'last active']) assert.ok(BOX.includes(w), 'the box no longer says: ' + w);
});

test('personal backup is off unless it is turned on for this computer, so it has no line', () => {
  assert.equal(require('./engine/personalbackupoffer').offer({}).shown, false);
});
