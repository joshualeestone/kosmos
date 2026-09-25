'use strict';

/**
 * #3568: engine/agytrust.js pre-answers agy's folder-trust question by adding the agent's folder
 * to ~/.gemini/antigravity-cli/settings.json `trustedWorkspaces`. Every case runs against a
 * sandbox home, never the real one.
 *
 *   node --test engine/agytrust.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
const { execFileSync } = require('node:child_process');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(nodePath.join(os.tmpdir(), 'agytrust-')));
process.on('exit', () => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

const { trustAgyFolder, settingsPath } = require('./agytrust');

let n = 0;
function home() { n += 1; const h = nodePath.join(SANDBOX, `home${n}`); fs.mkdirSync(h, { recursive: true }); return h; }
function folder(name) { const d = nodePath.join(SANDBOX, 'agents', name); fs.mkdirSync(d, { recursive: true }); return d; }
const read = (h) => JSON.parse(fs.readFileSync(settingsPath(h), 'utf8'));

test('a new folder is added to trustedWorkspaces, creating the settings file if there is none', () => {
  const h = home();
  const dir = folder('ada');
  assert.deepEqual(trustAgyFolder(dir, { home: h }), { ok: true, changed: true });
  assert.deepEqual(read(h).trustedWorkspaces, [dir]);
});

test('every other setting and every existing trusted folder is kept', () => {
  const h = home();
  fs.mkdirSync(nodePath.dirname(settingsPath(h)), { recursive: true });
  fs.writeFileSync(settingsPath(h), JSON.stringify({ trustedWorkspaces: ['/Users/someone'], theme: 'dark', model: { name: 'x' } }));
  const dir = folder('bea');
  trustAgyFolder(dir, { home: h });
  const s = read(h);
  assert.deepEqual(s.trustedWorkspaces, ['/Users/someone', dir]);
  assert.equal(s.theme, 'dark');
  assert.deepEqual(s.model, { name: 'x' });
});

test('running it again changes nothing', () => {
  const h = home();
  const dir = folder('cai');
  trustAgyFolder(dir, { home: h });
  const before = fs.readFileSync(settingsPath(h), 'utf8');
  assert.deepEqual(trustAgyFolder(dir, { home: h }), { ok: true, changed: false });
  assert.equal(fs.readFileSync(settingsPath(h), 'utf8'), before);
});

test('a settings file it cannot parse, or whose list is not a list, is left exactly as it was', () => {
  for (const body of ['{ not json', '[1,2]', JSON.stringify({ trustedWorkspaces: 'oops' })]) {
    const h = home();
    fs.mkdirSync(nodePath.dirname(settingsPath(h)), { recursive: true });
    fs.writeFileSync(settingsPath(h), body);
    const r = trustAgyFolder(folder('dee'), { home: h });
    assert.equal(r.ok, false, `accepted ${body}`);
    assert.equal(fs.readFileSync(settingsPath(h), 'utf8'), body, 'a settings file it could not read was rewritten');
  }
});

test('the folder is recorded as agy sees it, after symlinks (a /tmp folder is /private/tmp)', () => {
  const h = home();
  const real = folder('eli');
  const link = nodePath.join(SANDBOX, 'eli-link');
  fs.symlinkSync(real, link);
  trustAgyFolder(link, { home: h });
  assert.deepEqual(read(h).trustedWorkspaces, [real]);
});

test('a relative or missing argument is refused and writes nothing', () => {
  const h = home();
  assert.equal(trustAgyFolder('relative/dir', { home: h }).ok, false);
  assert.equal(trustAgyFolder(undefined, { home: h }).ok, false);
  assert.equal(fs.existsSync(settingsPath(h)), false);
});

test('as a script (how the supervisor calls it) it trusts the folder under HOME and exits 0, even on a bad argument', () => {
  const h = home();
  const dir = folder('fae');
  const script = nodePath.join(__dirname, 'agytrust.js');
  execFileSync(process.execPath, [script, dir], { env: { PATH: process.env.PATH, HOME: h } });
  assert.deepEqual(read(h).trustedWorkspaces, [dir]);
  execFileSync(process.execPath, [script], { env: { PATH: process.env.PATH, HOME: h } }); // throws if it exits non-zero
});
