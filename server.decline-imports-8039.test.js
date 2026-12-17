/**
 * kosmos#8039: "Continue without them" over HTTP. POST /api/agent/:name/decline-imports.
 *
 * Own file for the reason server.trust-restart-fallback-2129.test.js gives: the write targets the account's real config,
 * so this seals every root first. What must hold: only the person's page can answer; the screen is read again, so a press
 * after the question has gone changes nothing; the write lands on the account the agent runs on; and the thread route
 * offers the box only while the real dialog is on the screen.
 */
'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

const test = require('node:test');
const jobfix = require('./test-support/jobfixture');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');

const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'srv-decline-imports-8039-'));
const HOME = nodePath.join(SANDBOX, 'home');
const BIN = nodePath.join(SANDBOX, 'bin');
for (const d of [HOME, BIN, nodePath.join(SANDBOX, 'data'), nodePath.join(SANDBOX, 'workers'),
  nodePath.join(SANDBOX, 'launch'), nodePath.join(SANDBOX, 'projects')]) {
  fs.mkdirSync(d, { recursive: true });
}
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = nodePath.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = nodePath.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = nodePath.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_SYSTEMD_DIR = nodePath.join(process.env.AGENT_WORKFORCE_LAUNCH, 'systemd', 'user');
process.env.AGENT_WORKFORCE_PROJECTS = nodePath.join(SANDBOX, 'projects');
delete process.env.AGENT_WORKFORCE_CLAUDE_CONFIG;
delete process.env.CLAUDE_CONFIG_DIR;

const CLAUDE_BIN = nodePath.join(BIN, 'claude');
const TMUX_BIN = nodePath.join(BIN, 'tmux');
fs.writeFileSync(TMUX_BIN, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
// kosmos#9262: the Claude stand-in through runnerstub, so Windows can run it too (a .cmd beside it)
require('./test-support/runnerstub').writeRunnerStub(BIN, 'claude');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = CLAUDE_BIN;

const PANES = nodePath.join(SANDBOX, 'panes.txt');
const SCREEN = nodePath.join(SANDBOX, 'screen.txt');
process.env.AGENT_WORKFORCE_TMUX_BIN = nodePath.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = PANES;
process.env.AGENT_WORKFORCE_FAKE_SCREEN = SCREEN;
/* kosmos#9262: on Windows, fake-tmux.sh's reads AND chat's delivery calls served in process (the script cannot run
   there); elsewhere both do nothing. After every env var above, since loading engine/chat (and the store it requires) reads some of them once. */
require('./test-support/faketmux-win').serveOnWindows();
require('./test-support/faketmux-win').serveChatOnWindows();

const fleet = require('./test-support/fleet');
const create = require('./engine/create');
const trust = require('./engine/trust');
const store = require('./engine/store');

const DIALOG = [
  '────────────────────────────────',
  '  Allow external CLAUDE.md file imports?',
  '',
  '  External imports:',
  '    /Users/someone/.claude/NOTES.md',
  '',
  '  ❯ No, disable external imports',
  '    Yes, allow external imports',
  '',
  '  Enter to confirm · Esc to cancel',
].join('\n');

/* kosmos#9262: on Windows the running agents, for the restart's did-it-come-up look (jobfix.win32Processes: the live
   list and the supervisor's state file); null elsewhere. */
const procs = process.platform === 'win32' ? jobfix.win32Processes() : null;
/* Restarts counted at tmux's kill-session, and on Windows at the task's /Run (a Windows restart's steps, run
   46282830511: schtasks /End then /Run). Windows steps go to jobfix.win32Step, null off Windows. */
let restarts = 0;
const systemd = jobfix.systemdStub();
const fakeRun = (file, args) => {
  if (Array.isArray(args) && args[0] === 'kill-session') restarts += 1;
  if (/^schtasks(\.exe)?$/i.test(nodePath.win32.basename(String(file || ''))) && Array.isArray(args) && args[0] === '/Run') restarts += 1;
  return jobfix.win32Step(file, args) || systemd(file, args) || (Array.isArray(args) && args[0] === 'has-session' ? { ok: false, code: 1 } : { ok: true, stdout: '' });
};
create.setRunner(fakeRun);
require('./engine/remove').setRunner(fakeRun);

function born(name, configDir) {
  fs.mkdirSync(create.AGENTS_DIR, { recursive: true });
  fs.mkdirSync(create.workerDir(name), { recursive: true });
  fs.writeFileSync(jobfix.jobPath(name), jobfix.jobFor(name, CLAUDE_BIN, TMUX_BIN, null, configDir, 'claude'), 'utf8');
  store.writeProfile(name, { provider: 'anthropic' });
  fs.writeFileSync(PANES, fleet.line({ session: name + '-discord', title: 'working' }) + '\n');
  // kosmos#9262: on Windows a running agent is a process, which the restart finds through the table, not a pane
  if (procs) { procs.reset(); procs.start(name, 'claude'); }   // a fresh table per arm, so no arm reads another's agent
  return fs.realpathSync.native(create.workerDir(name)).split(nodePath.sep).join('/');
}
function account(label) {
  const dir = nodePath.join(SANDBOX, label);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(nodePath.join(dir, '.claude.json'), JSON.stringify({ projects: {} }), 'utf8');
  return dir;
}
const entry = (dir, key) => (JSON.parse(fs.readFileSync(nodePath.join(dir, '.claude.json'), 'utf8')).projects || {})[key];

const { start, server } = require('./server');
let base = '';
test.before(async () => { await start(0); base = 'http://127.0.0.1:' + server.address().port; });
test.after(() => {
  try { server.close(); } catch { /* the port is going away anyway */ }
  create.setRunner(null);
  require('./engine/remove').setRunner(null);
  if (procs) procs.stop();
  require('./engine/chat').setRunner(null);
  try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ }
});

async function press(name, { person = true } = {}) {
  const res = await fetch(base + '/api/agent/' + encodeURIComponent(name) + '/decline-imports', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(person ? { 'sec-fetch-site': 'same-origin' } : {}) },
    body: '{}',
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

test('with the dialog on the screen, the press writes the No on the agent\'s own account and restarts', async () => {
  const dir = account('acct-a');
  const other = account('acct-other');
  const folder = born('di-yes', dir);
  fs.writeFileSync(SCREEN, DIALOG);
  const before = restarts;
  const r = await press('di-yes');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.because, 'It is starting without those files.', JSON.stringify(r.body));
  const e = entry(dir, folder);
  assert.ok(e, 'nothing written on the account the agent runs on');
  assert.equal(e[trust.IMPORTS_KEY], false, 'it must never write a Yes');
  assert.equal(e[trust.IMPORTS_SHOWN_KEY], true);
  assert.equal(entry(other, folder), undefined, 'another account was written');
  assert.ok(restarts > before, 'it wrote and did not restart, so the agent stays at the dialog');
});

test('a typed message is refused at the dialog, and nothing reaches the pane', async () => {
  born('di-typed', account('acct-e'));
  fs.writeFileSync(SCREEN, DIALOG);
  const res = await fetch(base + '/api/agent/di-typed/thread', {
    method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }, body: JSON.stringify({ text: 'wait, what files?' }),
  });
  const body = await res.json().catch(() => ({}));
  assert.match(JSON.stringify(body), /a message typed now would answer No/, 'a line typed here would answer the dialog: ' + JSON.stringify(body));
  fs.writeFileSync(SCREEN, '❯ \n');
  const res2 = await fetch(base + '/api/agent/di-typed/thread', {
    method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }, body: JSON.stringify({ text: 'hello' }),
  });
  assert.doesNotMatch(JSON.stringify(await res2.json().catch(() => ({}))), /a message typed now would answer No/, 'CONTROL: refused with no dialog up');
});

test('an answer already on file while it still asks: nothing restarts, and it says the answer is not being read', async () => {
  const dir = account('acct-f');
  const folder = born('di-already', dir);
  fs.writeFileSync(nodePath.join(dir, '.claude.json'), JSON.stringify({ projects: { [folder]: { [trust.IMPORTS_KEY]: false, [trust.IMPORTS_SHOWN_KEY]: true } } }), 'utf8');
  fs.writeFileSync(SCREEN, DIALOG);
  const before = restarts;
  const r = await press('di-already');
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.match(r.body.because, /not being read/);
  assert.equal(restarts, before, 'it restarted, which only brings the question back');
});

test('an agent folder inside a repository rooted above it: refused with the terminal ending, nothing written, no restart', async () => {
  const dir = account('acct-g');
  const folder = born('di-inrepo', dir);
  const root = nodePath.dirname(folder);
  fs.mkdirSync(nodePath.join(root, '.git'), { recursive: true });
  try {
    fs.writeFileSync(SCREEN, DIALOG);
    const before = restarts;
    const r = await press('di-inrepo');
    assert.equal(r.status, 400, JSON.stringify(r.body));
    assert.match(r.body.because, /every folder under it/);
    assert.equal(entry(dir, folder), undefined);
    assert.equal(entry(dir, root), undefined, 'it wrote for the whole repository');
    assert.equal(restarts, before);
    /* The page does not offer a button the board would refuse. */
    const th = await (await fetch(base + '/api/agent/di-inrepo/thread')).json();
    assert.equal(th.asking, true, 'premise: it reads as asking');
    assert.equal(th.importsAsk, false, 'the box was offered for a folder the press refuses');
  } finally {
    fs.rmSync(nodePath.join(root, '.git'), { recursive: true, force: true });
  }
});

test('the question has gone: nothing is written and nothing restarts', async () => {
  const dir = account('acct-b');
  const folder = born('di-gone', dir);
  fs.writeFileSync(SCREEN, '❯ \n');
  const before = restarts;
  const r = await press('di-gone');
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(entry(dir, folder), undefined, 'a press after the question went wrote an answer');
  assert.equal(restarts, before);
});

test('only the person\'s page can answer: no screen header, no answer', async () => {
  const dir = account('acct-c');
  const folder = born('di-agent', dir);
  fs.writeFileSync(SCREEN, DIALOG);
  const before = restarts;
  const r = await press('di-agent', { person: false });
  assert.equal(r.status, 403, JSON.stringify(r.body));
  assert.equal(entry(dir, folder), undefined);
  assert.equal(restarts, before);
});

/* kosmos#10240: an agent whose folder is really under the home folder. This file keeps its agents' folders beside the
   home folder, not under it, so the folder is made under the home folder first and linked from where agents are kept
   (a junction on Windows, which needs no privilege). */
function bornUnderHome(name, configDir) {
  const real = nodePath.join(HOME, 'agents-under-home', name);
  fs.mkdirSync(real, { recursive: true });
  fs.mkdirSync(nodePath.dirname(create.workerDir(name)), { recursive: true });
  fs.symlinkSync(real, create.workerDir(name), process.platform === 'win32' ? 'junction' : 'dir');
  return born(name, configDir);
}

/* kosmos#11366: engine/importsfrom.js keeps the home reading while every file's size and times are unchanged. Two
   same-size rewrites inside one file-system tick (a few ms on Linux CI) look unchanged, so the test read the old
   answer. Each call sets the file's modified time n seconds ahead of now (n counts the calls), so no two rewrites
   share one and the reader always sees the change. Review 2: the reader also holds a slow call's answer for ten
   seconds without looking at the disk (SLOW_MS), so a loaded runner could fail the same assertion that way;
   setBudget() with no argument restores the default budget and forgets those held answers. Rewrite the home
   CLAUDE.md in this file only through writeHome. */
let homeWrites = 0;
function writeHome(file, text) {
  fs.writeFileSync(file, text);
  const t = new Date(Date.now() + 1000 * (++homeWrites));
  fs.utimesSync(file, t, t);
  require('./engine/importsfrom').importsFromForTests.setBudget();
}

test('kosmos#10240: the thread says the files are the home instructions\' own only when every listed one is', async () => {
  bornUnderHome('di-fromhome', account('acct-h'));
  const homeClaude = nodePath.join(HOME, '.claude');
  fs.mkdirSync(homeClaude, { recursive: true });
  const notes = nodePath.join(homeClaude, 'NOTES.md');
  fs.writeFileSync(notes, 'notes\n');
  writeHome(nodePath.join(homeClaude, 'CLAUDE.md'), '# Mine\n@NOTES.md\n');
  try {
    /* The dialog as Claude Code 2.1.337 draws it (a real capture, 2026-12-06): the list is taken only in that shape. */
    const drawn = (listed) => [
      '────────────────────────────────',
      '  Allow external CLAUDE.md file imports?',
      '',
      "  This project's CLAUDE.md or .claude/rules imports files outside the current working directory. Never allow this for third-party repositories.",
      '',
      '  External imports:',
      ...listed.map((p) => '    ' + p),
      '',
      '  Important: Only use Claude Code with files you trust. Accessing untrusted files may pose security risks https://code.claude.com/docs/en/security',
      '',
      '  ❯ No, disable external imports',
      '    Yes, allow external imports',
      '',
      '  Enter to confirm · Esc to disable',
    ].join('\n');
    const ask = async (listed, who) => {
      fs.writeFileSync(SCREEN, drawn(listed));
      return (await fetch(base + '/api/agent/' + (who || 'di-fromhome') + '/thread')).json();
    };
    const yes = await ask([notes]);
    assert.equal(yes.importsAsk, true, 'premise: the box is offered: ' + JSON.stringify({ asking: yes.asking, because: yes.questionBecause }));
    assert.equal(yes.importsFromHome, true);
    /* CONTROLS, each one thing away from the yes: a listed file the home instructions do not import; the same list
       with nothing imported at home. The box is still offered in both. */
    const mixed = await ask([notes, '/Users/someone/elsewhere/OWN.md']);
    assert.equal(mixed.importsAsk, true);
    assert.equal(mixed.importsFromHome, false, 'one listed file is not a home import');
    writeHome(nodePath.join(homeClaude, 'CLAUDE.md'), '# Mine\nno imports\n');
    const none = await ask([notes]);
    assert.equal(none.importsAsk, true);
    assert.equal(none.importsFromHome, false, 'the home instructions import nothing');
    /* Review round 2, two more controls with the SAME list and the home instructions importing it again. An agent
       whose folder is not under the home folder: it never reads the home instructions as a parent's file. And an
       agent on the default account: those are its own instructions. */
    writeHome(nodePath.join(homeClaude, 'CLAUDE.md'), '# Mine\n@NOTES.md\n\n');
    assert.equal((await ask([notes])).importsFromHome, true, 'CONTROL: the yes is back before the two refusals');
    born('di-outhome', account('acct-o'));
    const outside = await ask([notes], 'di-outhome');
    assert.equal(outside.importsAsk, true);
    assert.equal(outside.importsFromHome, false, 'an agent folder outside the home folder');
    /* The default account keeps its config in the home folder; without that file the box is not offered at all. */
    fs.writeFileSync(nodePath.join(HOME, '.claude.json'), JSON.stringify({ projects: {} }), 'utf8');
    bornUnderHome('di-default', null);
    const dflt = await ask([notes], 'di-default');
    assert.equal(dflt.importsAsk, true, 'premise: the box is offered to it');
    assert.equal(dflt.importsFromHome, false, 'the default account');
    /* Review round 3: the older, shorter drawing of the dialog (this file's DIALOG, with no Important paragraph) is
       not the shape the list is taken from, so the same agent and the same file get the plain sentence. */
    fs.writeFileSync(PANES, fleet.line({ session: 'di-fromhome-discord', title: 'working' }) + '\n');   // each born() left only its own pane
    assert.equal((await ask([notes])).importsFromHome, true, 'CONTROL: drawn the real way, this agent and this file are a yes');
    fs.writeFileSync(SCREEN, DIALOG.replace('    /Users/someone/.claude/NOTES.md', () => '    ' + notes));
    const older = await (await fetch(base + '/api/agent/di-fromhome/thread')).json();
    assert.equal(older.importsAsk, true);
    assert.equal(older.importsFromHome, false, 'a dialog drawn another way');
    /* And with no dialog up, neither field is set. */
    fs.writeFileSync(SCREEN, '❯ \n');
    const off = await (await fetch(base + '/api/agent/di-fromhome/thread')).json();
    assert.equal(off.importsAsk, false);
    assert.equal(off.importsFromHome, false);
  } finally {
    fs.rmSync(nodePath.join(HOME, '.claude.json'), { force: true });
    fs.rmSync(homeClaude, { recursive: true, force: true });
  }
});

test('the thread offers the box only while the real dialog is on the screen', async () => {
  born('di-thread', account('acct-d'));
  fs.writeFileSync(SCREEN, DIALOG);
  const on = await (await fetch(base + '/api/agent/di-thread/thread')).json();
  assert.equal(on.asking, true, 'premise: it reads as asking: ' + JSON.stringify({ asking: on.asking, because: on.questionBecause }));
  assert.equal(on.importsAsk, true);
  assert.equal(on.importsFromHome, false, 'kosmos#10240: a file nobody\'s home instructions import is not called theirs');
  fs.writeFileSync(SCREEN, '❯ \n');
  const off = await (await fetch(base + '/api/agent/di-thread/thread')).json();
  assert.equal(off.importsAsk, false, 'CONTROL: no dialog, no box');
});

/* kosmos#10032: decline-imports answers a saved answer with an unfinished restart through the same helper as Trust &
   Restart: the restart's reason starts its own sentence, without "Nothing was changed." (the answer WAS saved). */
test('kosmos#10032: a saved answer whose restart did not finish reads as two sentences, without "Nothing was changed."', () => {
  const { _savedThenWhyForTest: savedThenWhy } = require('./server');
  const remove = require('./engine/remove');
  const out = { outcome: 'partial', steps: [], because: `we could not close alice's window, so it may still be running the older instructions. ${remove.RESTART_MAY_HAVE_CLOSED}` };
  assert.equal(savedThenWhy('Your answer is saved.', out),
    `Your answer is saved. We could not close alice's window, so it may still be running the older instructions. ${remove.RESTART_MAY_HAVE_CLOSED}`);
  assert.equal(savedThenWhy('Your answer is saved.', { outcome: 'refused', because: 'alice is not running. Nothing was changed.' }),
    'Your answer is saved. alice is not running.', 'a name is never re-cased');
});
