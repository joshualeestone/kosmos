'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10405: a workflow team's setup answers are written into its project's folder (setup-answers-<team>.md), once,
 * and read back by projectFileText, which never follows a link and never reads a big file.
 * NO-CLOBBER, like the brief stub (#2706): the page asks for a team's specs again on every retry, and by then the
 * lead or the person may have edited the file. Best effort: an unknown project, a missing folder or a bad file name
 * writes nothing and never throws.
 */

const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-setupanswers-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'kosmos-projects');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.on('exit', () => {
  try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ }
});

const test = require('node:test');
const assert = require('node:assert/strict');
const projects = require('./projects');

let seq = 0;
function made() {
  seq += 1;
  const dir = path.join(SANDBOX, 'folder-' + seq);
  fs.mkdirSync(dir, { recursive: true });
  const p = projects.create({ name: 'Bills ' + seq, folder: dir });
  const id = (p && (p.id || (p.project && p.project.id))) || (projects.readAll().find((x) => x && x.folder && fs.realpathSync(x.folder) === fs.realpathSync(dir)) || {}).id;
  assert.ok(id, 'CONTROL: the project was made');
  return { id, dir };
}
const TEXT = '# Setup answers for Bills\n\n- ledger: Xero\n';

test('#10405: the answers file is written into the project folder once, and never over an edit (CONTROL: the first write lands)', () => {
  const { id, dir } = made();
  const file = path.join(dir, 'setup-answers.md');
  assert.equal(fs.existsSync(file), false, 'CONTROL: no file before');
  assert.equal(projects.seedSetupAnswers(id, 'setup-answers.md', TEXT), true);
  assert.equal(fs.readFileSync(file, 'utf8'), TEXT);
  fs.writeFileSync(file, TEXT + '- terms: Net 30\n');
  assert.equal(projects.seedSetupAnswers(id, 'setup-answers.md', TEXT), false, 'a retry writes nothing');
  assert.equal(fs.readFileSync(file, 'utf8'), TEXT + '- terms: Net 30\n', 'the edit survives');
});

test('#10405: an unknown project, a missing folder, or a name that is not a plain .md file writes nothing and never throws', () => {
  assert.equal(projects.seedSetupAnswers('no-such-project', 'setup-answers.md', TEXT), false);
  const gone = made();
  fs.rmSync(gone.dir, { recursive: true, force: true });
  assert.equal(projects.seedSetupAnswers(gone.id, 'setup-answers.md', TEXT), false);
  assert.equal(fs.existsSync(gone.dir), false, 'a missing folder is not made again');
  const { id, dir } = made();
  for (const bad of ['../escape.md', 'sub/x.md', 'x.txt', '', null, 'X.md']) {
    assert.equal(projects.seedSetupAnswers(id, bad, TEXT), false, String(bad));
  }
  assert.deepEqual(fs.readdirSync(dir).filter((f) => !/^brief\.md$/i.test(f)), [], 'nothing else was written');
  assert.equal(fs.existsSync(path.join(SANDBOX, 'escape.md')), false);
  for (const bad of [null, 5, {}]) assert.equal(projects.seedSetupAnswers(id, 'setup-answers.md', bad), false);
  assert.equal(projects.seedSetupAnswers(id, 'setup-answers.md', TEXT), true, 'CONTROL: the good call still writes');
});

test('#10405: projectFileText reads a plain file back, and returns null for a link, a big file, a folder, or no project', () => {
  const { id, dir } = made();
  const name = 'setup-answers-marketing.md';
  assert.equal(projects.projectFileText(id, name), null, 'nothing there yet');
  fs.writeFileSync(path.join(dir, name), TEXT);
  assert.equal(projects.projectFileText(id, name), TEXT, 'CONTROL: a plain file is read');
  const outside = path.join(SANDBOX, 'outside.md');
  fs.writeFileSync(outside, 'outside the folder\n');
  fs.symlinkSync(outside, path.join(dir, 'linked.md'));
  assert.equal(projects.projectFileText(id, 'linked.md'), null, 'a link is never followed');
  fs.writeFileSync(path.join(dir, 'big.md'), 'x'.repeat(65537));
  assert.equal(projects.projectFileText(id, 'big.md'), null, 'a file over 64 KiB is not read');
  fs.writeFileSync(path.join(dir, 'edge.md'), 'x'.repeat(65536));
  assert.equal(projects.projectFileText(id, 'edge.md').length, 65536, 'CONTROL: 64 KiB exactly is read');
  fs.mkdirSync(path.join(dir, 'adir.md'));
  assert.equal(projects.projectFileText(id, 'adir.md'), null, 'a folder is not a file');
  for (const bad of ['../outside.md', 'X.md', null]) assert.equal(projects.projectFileText(id, bad), null, String(bad));
  assert.equal(projects.projectFileText('no-such-project', name), null);
});
