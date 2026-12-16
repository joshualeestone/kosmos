'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10979: POST /api/project/:id/task/:n/ran takes `file`, an absolute path to a file in the project's folder, as the
 * run's proof. The board reads the file's modified time itself (a time in the body is ignored), and refuses, recording
 * nothing, a path outside the folder, a link, a hidden or skipped folder, a folder, or a file that is not there. The
 * engine rules are in engine/tasks.runfile-10979.test.js.
 *
 * ⚠️ SANDBOX EVERY ROOT BEFORE ANY REQUIRE (HOME included).
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-ransrv-10979-'));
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
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const { start, server } = require('./server');
const projects = require('./engine/projects');
const tasks = require('./engine/tasks');

let base;
test.before(async () => { await start(0); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => { try { server.close(); } catch { /* already down */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const ran = async (id, n, body) => {
  const res = await fetch(`${base}/api/project/${encodeURIComponent(id)}/task/${n}/ran`, { method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }, body: JSON.stringify(body) });
  return { status: res.status, json: await res.json().catch(() => null) };
};

function fresh(name) {
  const p = projects.create({ name });
  const n = tasks.create(p.id, { sentence: 'Export the report' }).number;
  tasks.setRepeat(p.id, n, { every: 'hour' });
  const folder = projects.readAll().find((x) => x.id === p.id).folder;
  assert.ok(folder && fs.existsSync(folder), 'CONTROL: the project has a folder on disk');
  return { id: p.id, n, folder };
}
const runsOf = (id, n) => tasks.byNumber(projects.readAll().find((x) => x.id === id), n);

test('#10979: a file in the folder is recorded with the time the board reads, never one the caller sends', async () => {
  const { id, n, folder } = fresh('Ran file ok');
  // kosmos#11275: Linux dates a file from a clock that ticks every few milliseconds, so one written at once can be dated before the rule.
  await new Promise((r) => setTimeout(r, 50));
  fs.mkdirSync(path.join(folder, 'out'));
  const file = path.join(folder, 'out', 'report.csv');
  fs.writeFileSync(file, 'a,b\n');
  const r = await ran(id, n, { note: 'exported', file, mtime: 0, fileAt: '2000-01-01T00:00:00Z' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.task.lastRunFile.name, 'out/report.csv');
  assert.equal(Date.parse(r.json.task.lastRunFile.at), Math.floor(fs.statSync(file).mtimeMs), 'the time is the file\'s own');
  assert.equal(r.json.task.lastRunFile.inRun, true);
  // CONTROL: a later run naming no file clears it (moved past the minute in which a second report is the same run).
  projects.mutate(id, (pr) => { const t = tasks.byNumber(pr, n); t.lastRunAt = new Date(Date.now() - 5 * 60 * 1000).toISOString(); return pr; });
  const plain = await ran(id, n, { note: 'again later' });
  assert.equal(plain.json.duplicate, undefined, 'CONTROL: the second run was recorded');
  assert.equal(plain.json.task.lastRunFile, undefined);
});

test('#10979: outside the folder, a link, a hidden folder, a folder, a missing file: refused, nothing recorded', async () => {
  const { id, n, folder } = fresh('Ran file refused');
  const outside = path.join(SANDBOX, 'elsewhere.csv');
  fs.writeFileSync(outside, 'x');
  fs.symlinkSync(outside, path.join(folder, 'link.csv'));
  fs.mkdirSync(path.join(folder, '.hidden'));
  fs.writeFileSync(path.join(folder, '.hidden', 'a.csv'), 'x');
  fs.mkdirSync(path.join(folder, 'sub'));
  const cases = [
    [outside, /not in this project's folder/],
    [path.join(folder, '..', path.basename(outside)), /not in this project's folder/],
    [path.join(folder, 'link.csv'), /not a file in this project's folder/],
    [path.join(folder, '.hidden', 'a.csv'), /not a file in this project's folder/],
    [path.join(folder, 'sub'), /not a file we can check/],
    [path.join(folder, 'gone.csv'), /not there/],
    [folder, /not in this project's folder/],
    ['', /name the file as a full path/],
    [42, /name the file as a full path/],
    ['exports/a.csv', /name the file as a full path/],   // review 4: the board never resolves against its own working folder
  ];
  for (const [file, why] of cases) {
    const r = await ran(id, n, { note: 'x', file });
    assert.equal(r.status, 400, String(file) + ': ' + JSON.stringify(r.json));
    assert.match(r.json.error, why, String(file));
    assert.match(r.json.error, /this run was not recorded$/, 'review 4: the refusal says the run was not recorded');
  }
  assert.equal(runsOf(id, n).lastRunAt, undefined, 'a refused run is not recorded');
  // CONTROL: the same route takes a real file in that folder.
  fs.writeFileSync(path.join(folder, 'ok.csv'), 'x');
  assert.equal((await ran(id, n, { note: 'x', file: path.join(folder, 'ok.csv') })).status, 200);
});

test('#10979 review 2: a path spelled through a link above the project, or through a linked folder, is the same file; a link out is not', async () => {
  const { id, n, folder } = fresh('Ran file spelling');
  fs.writeFileSync(path.join(folder, 'r.csv'), 'x');
  const real = fs.realpathSync(path.join(folder, 'r.csv'));
  const viaReal = await ran(id, n, { note: 'a', file: real });
  if (real !== path.join(folder, 'r.csv')) {   // on a Mac the temp folder is /var, really /private/var
    assert.equal(viaReal.status, 200, 'the real spelling of a file in the folder: ' + JSON.stringify(viaReal.json));
    assert.equal(viaReal.json.task.lastRunFile.name, 'r.csv');
  }
  const linkDir = path.join(SANDBOX, 'via-link');
  fs.symlinkSync(folder, linkDir);   // an agent whose working folder reaches the project through a link
  projects.mutate(id, (pr) => { const t = tasks.byNumber(pr, n); t.lastRunAt = new Date(Date.now() - 5 * 60 * 1000).toISOString(); return pr; });
  const viaLink = await ran(id, n, { note: 'b', file: path.join(linkDir, 'r.csv') });
  assert.equal(viaLink.status, 200, 'through a linked folder: ' + JSON.stringify(viaLink.json));
  assert.equal(viaLink.json.task.lastRunFile.name, 'r.csv');
  // CONTROL: a linked folder INSIDE the project that points out of it is still refused.
  const away = fs.mkdtempSync(path.join(SANDBOX, 'away-'));
  fs.writeFileSync(path.join(away, 'w.csv'), 'x');
  fs.symlinkSync(away, path.join(folder, 'out-link'));
  const out = await ran(id, n, { note: 'c', file: path.join(folder, 'out-link', 'w.csv') });
  assert.equal(out.status, 400, JSON.stringify(out.json));
  assert.match(out.json.error, /not in this project's folder|not a file in this project's folder/);
});

test('#10979 review 2: a name over 500 characters inside the folder is refused with its own sentence', async () => {
  const { id, n, folder } = fresh('Ran file long');
  const r = await ran(id, n, { note: 'x', file: path.join(folder, 'a'.repeat(200), 'b'.repeat(200), 'c'.repeat(200) + '.csv') });
  assert.equal(r.status, 400);
  assert.match(r.json.error, /longer than 500 characters/);
});

test('#10979 review 5: on a disk that ignores case, a path spelled in another case is the same file', async (t) => {
  const { id, n, folder } = fresh('Ran file case');
  fs.writeFileSync(path.join(folder, 'r.csv'), 'x');
  const other = path.join(path.dirname(folder), path.basename(folder).toUpperCase());
  if (other === folder || !fs.existsSync(other)) { t.skip('this disk tells case apart, so another spelling is another folder'); return; }
  const r = await ran(id, n, { note: 'a', file: path.join(other, 'r.csv') });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.task.lastRunFile.name, 'r.csv');
});

test('#10979 review 6: a file too deep, or inside a folder Kosmos does not list, is refused as what it is', async () => {
  const { id, n, folder } = fresh('Ran file limits');
  fs.mkdirSync(path.join(folder, 'a', 'b', 'c', 'd'), { recursive: true });
  fs.writeFileSync(path.join(folder, 'a', 'b', 'c', 'd', 'deep.csv'), 'x');
  fs.mkdirSync(path.join(folder, 'dist'));
  fs.writeFileSync(path.join(folder, 'dist', 'out.csv'), 'x');
  fs.writeFileSync(path.join(folder, 'a', 'b', 'c', 'ok.csv'), 'x');
  const deep = await ran(id, n, { note: 'x', file: path.join(folder, 'a', 'b', 'c', 'd', 'deep.csv') });
  assert.equal(deep.status, 400);
  assert.match(deep.json.error, /more than 3 folders down in the project folder/);
  const dist = await ran(id, n, { note: 'x', file: path.join(folder, 'dist', 'out.csv') });
  assert.equal(dist.status, 400);
  assert.match(dist.json.error, /inside a dist folder, which Kosmos does not look in/);
  assert.doesNotMatch(dist.json.error, new RegExp(folder.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), 'no folder path echoed');
  const ok = await ran(id, n, { note: 'x', file: path.join(folder, 'a', 'b', 'c', 'ok.csv') });
  assert.equal(ok.status, 200, 'CONTROL: 3 folders down is in: ' + JSON.stringify(ok.json));
});

test('#10979 review 6: a retry of a recorded run is that run even if its file moved since', async () => {
  const { id, n, folder } = fresh('Ran file retry');
  fs.writeFileSync(path.join(folder, 'r.csv'), 'x');
  const first = await ran(id, n, { note: 'x', file: path.join(folder, 'r.csv'), run_id: 'abcdef0123456789' });
  assert.equal(first.status, 200, JSON.stringify(first.json));
  fs.renameSync(path.join(folder, 'r.csv'), path.join(folder, 'moved.csv'));
  projects.mutate(id, (pr) => { const t = tasks.byNumber(pr, n); t.lastRunAt = new Date(Date.now() - 5 * 60 * 1000).toISOString(); return pr; });
  const retry = await ran(id, n, { note: 'x', file: path.join(folder, 'r.csv'), run_id: 'abcdef0123456789' });
  assert.equal(retry.status, 200, JSON.stringify(retry.json));
  assert.equal(retry.json.duplicate, true);
  const other = await ran(id, n, { note: 'x', file: path.join(folder, 'r.csv'), run_id: '0123456789abcdef' });
  assert.equal(other.status, 400, 'CONTROL: a new command naming the moved file is refused');
});

test('#10979 review 8: a task that does not repeat, or no such task, gives its own reason, not the file sentence', async () => {
  const { id, n, folder } = fresh('Ran file order');
  const bad = path.join(folder, 'missing.csv');
  tasks.setRepeat(id, n, null);
  const plain = await ran(id, n, { note: 'x', file: bad });
  assert.equal(plain.status, 400);
  assert.match(plain.json.error, /that task does not repeat/);
  const none = await ran(id, 999, { note: 'x', file: bad });
  assert.match(none.json.error, /there is no task by that number/);
  tasks.setRepeat(id, n, { every: 'hour' });
  const back = await ran(id, n, { note: 'x', file: bad });
  assert.match(back.json.error, /not there any more/, 'CONTROL: a repeating task still judges the file');
});
