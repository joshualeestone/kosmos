'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10026: on a board that does not update the install it runs from (#9560), the automatic-updates switch said
   "New versions install themselves" directly under a card saying this board does not update the install. GET and PUT
   /api/autoupdate now carry heldHere, the board's own sentence, and the page shows it in place of that caption.

   The route is asked on the real server, with a stand-in install whose board.pid names another process (other), no
   process (unknown), or this one (the control: no heldHere). The page half lifts the real autoPaint.

     node --test server.autoheld-10026.test.js */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-autoheld-10026-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = path.join(SANDBOX, 'claude-config-dir');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const { start, server } = require('./server');
const update = require('./engine/update');
const { scriptOf, lift } = require('./test-support/page');

const SENTENCE = 'This board does not update its install, so this setting has no effect here.';
const PAGE_HEADERS = { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' };
const OTHER_PID = String(process.pid + 4242);

function standInInstall(pid) {
  const root = fs.mkdtempSync(path.join(SANDBOX, 'install-'));
  fs.mkdirSync(path.join(root, 'runtime', 'bin'), { recursive: true });
  fs.mkdirSync(path.join(root, 'app'), { recursive: true });
  fs.writeFileSync(path.join(root, 'runtime', 'bin', 'node'), '#!/bin/sh\n', { mode: 0o755 });
  fs.writeFileSync(path.join(root, 'app', 'server.js'), '');
  if (pid !== null) fs.writeFileSync(path.join(root, 'board.pid'), pid);
  return root;
}
function installOwnedBy(pid, plat = 'darwin', arch = 'arm64') {
  const root = standInInstall(pid);
  update.setPlatform(plat, arch);
  update.setInstalledRoot(() => root);
  update.setInstallOwnerCheckForTests(true);
}

let base;
test.before(async () => { await start(0); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => {
  update.setPlatform(null); update.setInstalledRoot(null); update.setInstallOwnerCheckForTests(false);
  server.closeAllConnections(); server.close();
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});
const get = async () => { const res = await fetch(base + '/api/autoupdate', { headers: PAGE_HEADERS }); return { status: res.status, body: await res.json() }; };
const put = async (on) => {
  const res = await fetch(base + '/api/autoupdate', { method: 'PUT', headers: PAGE_HEADERS, body: JSON.stringify({ on }) });
  return { status: res.status, body: await res.json() };
};

test('the sentence the board sends is the one this file expects', () => {
  assert.equal(update.AUTO_HELD_HERE, SENTENCE);
});

test('control: the install\'s own board answers the switch with no heldHere', async () => {
  installOwnedBy(String(process.pid));
  assert.equal(update.autoHeldHere(), null);
  const r = await get();
  assert.equal(r.status, 200);
  assert.equal(typeof r.body.on, 'boolean');
  assert.equal('heldHere' in r.body, false, 'the owning board says nothing about a hold');
});

for (const [name, pid] of [['another board', OTHER_PID], ['no board recorded', null]]) {
  test(`an install that belongs to ${name}: GET carries heldHere and still the saved switch`, async () => {
    installOwnedBy(pid);
    const r = await get();
    assert.equal(r.status, 200);
    assert.equal(r.body.heldHere, SENTENCE);
    assert.equal(typeof r.body.on, 'boolean', 'the switch is still shown as saved');
  });
}

test('a save on a board that does not own its install is kept, and its answer carries heldHere too', async () => {
  installOwnedBy(OTHER_PID);
  const off = await put(false);
  assert.equal(off.status, 200);
  assert.equal(off.body.on, false);
  assert.equal(off.body.heldHere, SENTENCE);
  const on = await put(true);
  assert.equal(on.body.on, true);
  assert.equal(on.body.heldHere, SENTENCE);
  installOwnedBy(String(process.pid));   // the same saved value, read by the owning board: no sentence
  const mine = await get();
  assert.equal(mine.body.on, true);
  assert.equal('heldHere' in mine.body, false);
});

/* Review 1: on Linux the board never installs on its own, and on a Kosmos Cloud computer this switch turns the nightly
   update off (engine/cloudnightly.js reads it and asks no owner). "No effect here" would be false there, so a Linux
   board says nothing even when board.pid names another process. The Mac arm above, same pid, is the control. */
test('a Linux board whose install another board owns sends no heldHere', async () => {
  installOwnedBy(OTHER_PID, 'linux', 'x64');
  assert.equal(update.autoHeldHere(), null);
  const r = await get();
  assert.equal(r.status, 200);
  assert.equal('heldHere' in r.body, false);
  installOwnedBy(OTHER_PID);   // the same install on a Mac: held
  assert.equal((await get()).body.heldHere, SENTENCE);
});

/* The page: the real paintSwitch and autoPaint, on stand-in elements. */
const SCRIPT = scriptOf(fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8'));
function elStub() {
  const attrs = {}; const classes = new Set();
  return {
    hidden: false, textContent: '',
    classList: { toggle(c, on) { if (on) classes.add(c); else classes.delete(c); }, add(c) { classes.add(c); }, remove(c) { classes.delete(c); }, contains(c) { return classes.has(c); } },
    setAttribute(k, v) { attrs[k] = String(v); }, getAttribute(k) { return k in attrs ? attrs[k] : null; }, removeAttribute(k) { delete attrs[k]; },
  };
}
function page() {
  const els = {};
  const document = { getElementById(id) { if (!(id in els)) els[id] = elStub(); return els[id]; } };
  const src = 'let AUTO_EPOCH=0;\n' + lift(SCRIPT, 'paintSwitch') + '\n' + lift(SCRIPT, 'autoPaint') + '\nreturn autoPaint;';
  // eslint-disable-next-line no-new-func
  const autoPaint = new Function('document', src)(document);
  document.getElementById('auto-held').hidden = true;   // as the markup has it
  return { els, autoPaint };
}

test('the page markup has the caption and the held line, the held line hidden', () => {
  const html = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
  assert.equal((html.match(/id="auto-hint"/g) || []).length, 1);
  assert.match(html, /<p class="dhint" id="auto-held"[^>]* hidden><\/p>/);
});

test('page: a held answer shows the board\'s sentence in place of "install themselves", switch as saved', () => {
  const { els, autoPaint } = page();
  autoPaint({ ok: true, on: true, heldHere: SENTENCE });
  assert.equal(els['auto-held'].textContent, SENTENCE);
  assert.equal(els['auto-held'].hidden, false);
  assert.equal(els['auto-hint'].hidden, true, 'the caption that is false here is not shown');
  assert.equal(els['auto-toggle'].getAttribute('aria-checked'), 'true');
  assert.equal(els['auto-toggle'].hidden, false, 'the switch is not hidden');
});

test('page control: an answer with no heldHere keeps the usual caption, and a later one puts it back', () => {
  const { els, autoPaint } = page();
  autoPaint({ ok: true, on: true });
  assert.equal(els['auto-hint'].hidden, false);
  assert.equal(els['auto-held'].hidden, true);
  assert.equal(els['auto-held'].textContent, '');
  autoPaint({ ok: true, on: false, heldHere: SENTENCE });
  assert.equal(els['auto-hint'].hidden, true);
  autoPaint({ ok: true, on: false });
  assert.equal(els['auto-hint'].hidden, false, 'back to the usual caption');
  assert.equal(els['auto-held'].hidden, true);
  assert.equal(els['auto-held'].textContent, '');
});

test('page: an unread setting on a fresh page, or a heldHere that is not a sentence, shows the usual caption', () => {
  for (const r of [null, { ok: true, on: true, heldHere: true }, { ok: true, on: true, heldHere: '' }, { ok: true, on: true, heldHere: { a: 1 } }]) {
    const { els, autoPaint } = page();
    autoPaint(r);
    assert.equal(els['auto-hint'].hidden, false, JSON.stringify(r));
    assert.equal(els['auto-held'].hidden, true, JSON.stringify(r));
  }
});

/* Review 2: a read that fails says nothing about the hold, so it must not put "install themselves" back on a held
   board, nor the held line on an owning one. */
test('page: an unread setting leaves the caption as the last answer left it', () => {
  const held = page();
  held.autoPaint({ ok: true, on: true, heldHere: SENTENCE });
  held.autoPaint(null);
  assert.equal(held.els['auto-hint'].hidden, true, 'the false caption does not come back');
  assert.equal(held.els['auto-held'].hidden, false);
  assert.equal(held.els['auto-held'].textContent, SENTENCE);
  assert.equal(held.els['auto-toggle'].hidden, true, 'and the switch is unread, as before');
  const mine = page();
  mine.autoPaint({ ok: true, on: true });
  mine.autoPaint(null);
  assert.equal(mine.els['auto-hint'].hidden, false);
  assert.equal(mine.els['auto-held'].hidden, true);
});
