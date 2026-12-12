'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/* kosmos#10935 (Josh, 2026-12-12 16:56): the Kosmos Guide knows Kosmos's desktop apps and phone apps and how a
   person gets each. A new guide's instructions carry the section; a guide born before it gets the section once at
   start, after its own lines; another agent never does. The links are pinned here because they were measured
   live on 12-12 (each answered with the real download or store listing): change one only after reading the page
   it names. */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-guideapps-')));
const mk = (n) => { const d = path.join(SANDBOX, n); fs.mkdirSync(d, { recursive: true }); return d; };
process.env.AGENT_WORKFORCE_HOME = mk('home');
process.env.AGENT_WORKFORCE_DATA = mk('data');
process.env.AGENT_WORKFORCE_WORKERS = mk('workers');
process.env.AGENT_WORKFORCE_PROJECTS = mk('projects');

const test = require('node:test');
const assert = require('node:assert/strict');
const roles = require('./roles');
const create = require('./create');
const setupAssistant = require('./setup-assistant');

const LINKS = [
  'https://installkosmos.com',
  'curl -fsSL https://installkosmos.com/setup | sh',
  'https://apps.apple.com/us/app/kosmos-ai-agent-manager/id6824041543',
  'https://play.google.com/store/apps/details?id=io.kosmos.app',
];
const count = (text, s) => text.split(s).length - 1;

test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));

test('#10935 a new guide knows the desktop and phone apps, their links and what a phone needs', () => {
  const text = roles.byKey('setup').instructions;
  assert.equal(count(text, roles.GUIDE_APPS_HEADING), 1);
  for (const must of LINKS) assert.ok(text.includes(must), 'the guide lost: ' + must);
  for (const must of ['**Mac:**', '**Windows:**', '**Linux:**', '**iPhone:**', '**Android:**',
    'macOS 13.5', 'Windows 10 or later', 'iOS 16', 'Kosmos+', 'same account', 'approve it']) {
    assert.ok(text.includes(must), 'the guide lost: ' + must);
  }
  /* Its other rules are still there, the secrets section last before the shared block. */
  assert.ok(text.indexOf(roles.GUIDE_APPS_HEADING) < text.indexOf(roles.GUIDE_SECRETS_HEADING), 'the apps section moved after the secrets rule');
  assert.ok(text.includes('## Where to start with them, in this order'), 'the guide lost its start order');
  assert.ok(!roles.byKey('pm').instructions.includes(roles.GUIDE_APPS_HEADING), 'CONTROL: the section is the guide\'s own');
});

test('#10935 the section claims no more than was measured: no price, and the phone part names no Linux computer', () => {
  const section = roles.GUIDE_APPS_LINES.join('\n');
  assert.ok(!/\$\s*\d/.test(section), 'the section names a price');
  const phone = section.slice(section.indexOf('A phone app'));
  assert.ok(phone.length > 0 && phone.includes('Mac or Windows PC'), 'CONTROL: the phone part was found');
  assert.ok(!/linux/i.test(phone), 'the phone part claims a Linux computer works with the phone apps');
});

test('#10935 the board start and an adopted guide both run the refresh', () => {
  const src = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  assert.match(src('server.js'), /setupAssistant\.refreshGuideApps\(\)/, 'the board start no longer adds the section to an existing guide');
  assert.match(src('engine/setup-assistant.js'), /refreshGuideApps\(\{ name \}\)/, 'an adopted guide no longer gets the section');
});

test('#10935 a guide born before this gets the section once, after its own lines; another agent is untouched', () => {
  const GUIDE = 'guidebot';
  const OTHER = 'helperbot';
  for (const n of [GUIDE, OTHER]) {
    fs.mkdirSync(create.workerDir(n), { recursive: true });
    fs.writeFileSync(path.join(create.workerDir(n), 'CLAUDE.md'), `# ${n}\n\nBorn before #10935.\n`);
  }
  const isGuide = (n) => n === GUIDE;
  const read = (n) => fs.readFileSync(path.join(create.workerDir(n), 'CLAUDE.md'), 'utf8');
  assert.equal(setupAssistant.refreshGuideApps({ name: GUIDE, isGuide }), true);
  const text = read(GUIDE);
  assert.ok(text.startsWith(`# ${GUIDE}\n\nBorn before #10935.\n\n${roles.GUIDE_APPS_HEADING}\n`), 'its own lines were not kept, or the section is not after them');
  for (const must of LINKS) assert.ok(text.includes(must), 'the existing guide was not given: ' + must);
  assert.equal(setupAssistant.refreshGuideApps({ name: GUIDE, isGuide }), false, 'the section was added a second time on the next start');
  assert.equal(count(read(GUIDE), roles.GUIDE_APPS_HEADING), 1);
  assert.equal(setupAssistant.refreshGuideApps({ name: OTHER, isGuide }), false);
  assert.ok(!read(OTHER).includes(roles.GUIDE_APPS_HEADING), 'another agent was given the guide\'s section');
});
