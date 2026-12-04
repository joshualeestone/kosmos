'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* #3614: the agent page's Files block, as #3757 reshaped it (no section while there are no files;
 * View All with any file, even one (#3994); Open in Finder on the Files screen). Placement is checked on the shipped markup (directly under
 * the four-pack, inside the left column); the painter is the REAL function lifted from
 * web/index.html, run against a stub DOM and fetch.
 *
 *   node --test web.agent-files-3614.test.js
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
// CURRENT is a REAL board card (fixture-discipline): sandbox the roots before requiring the fleet.
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-agentfiles-page-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
const test = require('node:test');
const assert = require('node:assert/strict');
const page = require('./test-support/page');
const fleet = require('./test-support/fleet');
const BOARD = fleet.install([fleet.agent('ana'), fleet.agent('bix')]);
const card = (name) => BOARD.agents.find((c) => c.sessionName === name);
test.after(() => { try { BOARD.restore(); } catch { /* restored */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const PAGE = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = page.scriptOf(PAGE);
// #6724: the Files screen is the browser now: its row, path and folder helpers come with it.
const FNS = page.liftAll(SCRIPT, ['agentFileRow', 'fileDay', 'fileFingerprint', 'rowKey', 'focusedRowKey', 'refocusRow', 'paintAgentFiles', 'folderIcon', 'agentDirRow', 'agentFilesPath', 'paintAgentFilesAll', 'agentFileWithDownload', 'filesSortMode', 'filesSorted', 'agentFilesAllRows']);   // kosmos#7952: the Files screen's download button; kosmos#8627: its sort and its rows

test('the Files block sits directly under the four-pack, inside the left column, with the Explorer copy', () => {
  const navEnd = PAGE.indexOf('</nav>', PAGE.indexOf('id="d-nav"'));
  const files = PAGE.indexOf('id="d-files"');
  const secs = PAGE.indexOf('<div class="dsecs">');
  assert.ok(navEnd > 0 && files > navEnd, 'the Files block is not after the four-pack');
  assert.ok(files < secs, 'the Files block is not in the left column (it is after .dsecs opens)');
  assert.equal(PAGE.slice(navEnd, files).replace(/<!--[\s\S]*?-->/g, '').trim().startsWith('</nav>'), true, 'something else sits between the four-pack and Files');
  assert.match(PAGE, /id="d-files-finder"[^>]*data-win-copy="docsOpenFolder"/, 'the Finder button has no Windows copy');
  assert.match(SCRIPT, /paintAgentFiles\(a\.sessionName\)/, 'opening an agent does not paint its Files');
  assert.match(SCRIPT, /!document\.getElementById\('panel-detail'\)\.hidden\) paintAgentFiles\(CURRENT\.sessionName\)/, 'the poll does not refresh the Files list');
});

function harness(respond, current = card('ana'), linux = false) {
  const make = (id) => {
    const el = { id, textContent: '', hidden: false, children: [], append(...c) { this.children.push(...c); } };
    Object.defineProperty(el, 'textContent', {
      get() { return this._t || ''; },
      set(v) { this._t = v; if (v === '') this.children = []; },
    });
    return el;
  };
  const el = {};
  for (const id of ['d-files', 'd-files-list', 'd-files-msg', 'd-files-all', 'd-filesall-list', 'd-filesall-msg', 'd-filesall-more', 'd-filesall-path', 'd-sec-files']) el[id] = make(id);
  el['d-sec-files'].hidden = true;
  const document = {
    getElementById: (id) => el[id] || null,
    createElement: () => {
      const node = { className: '', dataset: {}, textContent: '', parts: [], append(...c) { this.parts.push(...c); }, insertAdjacentHTML() {}, setAttribute() {} };
      return node;
    },
    querySelector: () => null,
  };
  const calls = [];
  const env = { CURRENT: current, LINUX: linux };
  const make2 = new Function('document', 'fetch', 'fileIcon', 'pjSize', 'asSentence', 'env',
    'let AGENT_FILES_EPOCH = 0; let AGENT_FILES_STAMP = null; let AGENT_FILES_ALL_EPOCH = 0; const AGENT_FILES_SHOWN = 10;\n'
    + 'let AGENT_FILES_DIR = ""; let AGENT_FILES_ALL_STAMP = null; let AGENT_FILES_FOCUS = false;\n'   // #6724
    + /const FILES_SORTS = \[[^\]]*\];/.exec(SCRIPT)[0] + ' let AGENT_FILES_SORT = "az"; let AGENT_FILES_ALL_SHOWN = null;\n'   // kosmos#8627: the page's own list; these rows are pinned A to Z, the sort itself is web.files-sort-8627.test.js
    + 'const kplusRemote = () => false;\n'   // #5165: at the computer
    + 'const onLinux = () => env.LINUX;\n'   // #5865: a Mac board unless the test says Linux
    + 'const platformCopy = (key, mac) => mac;\n'   // #5865: the overflow line names the button in its platform's words
    + 'const detailSection = (k) => document.getElementById("d-sec-" + k);\n'
    + 'const CURRENT_REF = env; \n'
    + FNS.replace(/\bCURRENT\b/g, 'CURRENT_REF.CURRENT')
    + '\nreturn { paintAgentFiles, paintAgentFilesAll, resetStamp: () => { AGENT_FILES_STAMP = null; } };');
  const api = make2(document, async (url) => {
    calls.push(url);
    const out = respond(url);
    const status = (out && out.__status) || 200;
    return { ok: status < 400, status, json: async () => out };
  }, () => '', (n) => n + ' B',   // a stand-in pjSize, so these rows show the raw count; the real one is web.filerows-9847.test.js
   (t) => t.charAt(0).toUpperCase() + t.slice(1) + (/[.!?]$/.test(t) ? '' : '.'), env);
  return { el, api, calls, env };
}

test('#3757: no files (a folder not made yet, or an empty one) shows no Files section at all', async () => {
  for (const answer of [{ ok: true, missing: true, files: [], total: 0, stamp: 'missing' }, { ok: true, files: [], total: 0, stamp: 'e' }]) {
    const h = harness(() => answer);
    await h.api.paintAgentFiles('ana');
    assert.equal(h.el['d-files'].hidden, true, 'an agent with no files still shows the Files section');
    assert.equal(h.el['d-files-msg'].textContent, '', 'an empty-state sentence was written');
    assert.equal(h.el['d-files-list'].children.length, 0);
    assert.equal(h.calls[0], '/api/agent/ana/files?limit=10', 'the list does not ask for the number it shows');
  }
});

test('files render as rows with name and size (#6497: the date is the hover text); the rest are counted', async () => {
  const h = harness(() => ({ ok: true, total: 3, stamp: 's1', files: [
    { name: 'report.pdf', size: 2048, modified: '2026-09-20T10:00:00Z' },
    { name: 'notes.md', size: 10, modified: '2026-09-19T10:00:00Z' },
  ] }));
  await h.api.paintAgentFiles('ana');
  const rows = h.el['d-files-list'].children;
  assert.equal(rows.length, 2);
  assert.equal(rows[0].dataset.doc, 'report.pdf');
  assert.equal(rows[0].parts[0].textContent, 'report.pdf');
  assert.match(rows[0].parts[1].textContent, /2048 B$/);
  // #6497 (Mona's noise pass): the narrow panel shows the size only, so the names get the room; the date is kept as
  // the row's hover text. The Files screen (View All) keeps it on the row (below).
  assert.doesNotMatch(rows[0].parts[1].textContent, /·/, 'the narrow panel still shows a date on the row');
  const day = new Function(page.lift(SCRIPT, 'fileDay') + '\nreturn fileDay;')()('2026-09-20T10:00:00Z');   // kosmos#9847: the month as a word
  assert.equal(rows[0].title, 'report.pdf, changed ' + day, 'the date is no longer anywhere on the row');
  const fs2 = harness(() => ({ ok: true, total: 1, files: [{ name: 'report.pdf', size: 2048, modified: '2026-09-20T10:00:00Z' }] }));
  await fs2.api.paintAgentFilesAll('ana');
  assert.equal(fs2.el['d-filesall-list'].children[0].parts[1].textContent, day + ' · 2048 B', 'CONTROL: the Files screen keeps the date on the row');
  assert.equal(h.el['d-files-msg'].textContent, '');
  assert.equal(h.el['d-files'].hidden, false, 'an agent with files does not show the section');
  assert.equal(h.el['d-files-all'].hidden, false, '#3757: more files than listed, and no View All');
  // #3994 (Josh, 2026-09-26): ONE file, every file listed, and View All still shows, because it is the
  // way to Open in Finder ("even if there is only one file"). This replaced #3757's more-than-listed rule.
  const all = harness(() => ({ ok: true, total: 1, stamp: 's1', files: [{ name: 'only.txt', size: 1 }] }));
  await all.api.paintAgentFiles('ana');
  assert.equal(all.el['d-files'].hidden, false);
  assert.equal(all.el['d-files-all'].hidden, false, '#3994: one file, and no View All (no way to Open in Finder)');
  // CONTROL: no files is still no section, and so no View All (#3757).
  const none = harness(() => ({ ok: true, total: 0, stamp: 's0', files: [] }));
  await none.api.paintAgentFiles('ana');
  assert.equal(none.el['d-files'].hidden, true);
  assert.equal(none.el['d-files-all'].hidden, true);
});

test('an unchanged folder is not repainted; a changed one is', async () => {
  let stamp = 's1';
  let files = [{ name: 'a.txt', size: 1, modified: '2026-09-20T10:00:00Z' }];
  const h = harness(() => ({ ok: true, total: files.length, stamp, files }));
  await h.api.paintAgentFiles('ana');
  const first = h.el['d-files-list'].children[0];
  await h.api.paintAgentFiles('ana');
  assert.equal(h.el['d-files-list'].children[0], first, 'an unchanged folder was repainted');
  stamp = 's2'; files = [{ name: 'b.txt', size: 1, modified: '2026-09-21T10:00:00Z' }, ...files];
  await h.api.paintAgentFiles('ana');
  assert.equal(h.el['d-files-list'].children[0].dataset.doc, 'b.txt', 'a changed folder was not repainted');
});

test('a read the server refuses shows its reason; an answer for another agent is not painted', async () => {
  const refused = harness(() => ({ ok: false, because: 'this agent’s Files is a link to somewhere else, so Kosmos will not list or open it', files: [] }));
  await refused.api.paintAgentFiles('ana');
  assert.match(refused.el['d-files-msg'].textContent, /is a link to somewhere else/);
  assert.equal(refused.el['d-files'].hidden, false, 'a read that failed is not "no files": its reason must show');
  const other = harness(() => ({ ok: true, total: 1, stamp: 'x', files: [{ name: 'theirs.txt', size: 1 }] }), card('bix'));
  await other.api.paintAgentFiles('ana');
  assert.equal(other.el['d-files-list'].children.length, 0, 'one agent’s files were painted under another agent');
});

test('a 404 (no folder of its own) is no files in the sidebar, and on the Files screen says so in agent-page words; reasons are sentences', async () => {
  const h = harness(() => ({ __status: 404, ok: false, because: 'there is no agent by that name on this computer' }));
  await h.api.paintAgentFiles('ana');
  assert.equal(h.el['d-files'].hidden, true, '#3757: an agent with no folder of its own showed a Files section');
  assert.doesNotMatch(h.el['d-files-msg'].textContent, /no agent by that name/, 'the agent page told the person their open agent does not exist');
  await h.api.paintAgentFilesAll('ana');
  assert.match(h.el['d-filesall-msg'].textContent, /This agent has no folder of its own on this computer/);
  assert.doesNotMatch(h.el['d-filesall-msg'].textContent, /no agent by that name/);
  const r = harness(() => ({ ok: false, because: 'this is a file, not a folder' }));
  await r.api.paintAgentFiles('ana');
  assert.equal(r.el['d-files-msg'].textContent, 'This is a file, not a folder.', 'a reason was shown unformed');
});

/* The two click handlers are listeners, not named functions, so they are exercised through the
   shipped source: each must re-check the agent after its await, clear on a plain success, and
   the reveal handler must not repaint over its own failure. */
test('the click handlers: agent re-checked after the await, success clears, a failed reveal keeps its reason', () => {
  const at = SCRIPT.indexOf("for (const [listId, msgId] of [['d-files-list', 'd-files-msg'], ['d-filesall-list', 'd-filesall-msg']]) document.getElementById(listId) && document.getElementById(listId).addEventListener('click'");
  const reveal = SCRIPT.indexOf("document.getElementById('d-files-finder') && document.getElementById('d-files-finder').addEventListener('click'");
  assert.ok(at > 0 && reveal > at, 'the handlers moved; update this test');
  const openSrc = SCRIPT.slice(at, reveal);
  const revealSrc = SCRIPT.slice(reveal, SCRIPT.indexOf('\n});', reveal) + 4); // the handler's own closing line
  assert.match(openSrc, /const who = CURRENT\.sessionName/);
  assert.match(openSrc, /CURRENT && CURRENT\.sessionName === who\) msg\.textContent = say/, 'the open handler writes without re-checking the agent');
  assert.match(openSrc, /res\.ok \? \(b\.revealedInstead \? \(b\.say \|\| ''\) : ''\)/, 'a plain success does not clear an old refusal');
  assert.match(revealSrc, /if \(!CURRENT \|\| CURRENT\.sessionName !== who\) return;/, 'the reveal handler writes without re-checking the agent');
  assert.match(revealSrc, /if \(failed\) \{ if \(msg\) msg\.textContent = failed; return; \}/, 'a failed reveal is repainted over');
  assert.ok(revealSrc.indexOf('if (failed)') < revealSrc.indexOf('paintAgentFiles(who)'), 'the repaint runs before the failure is handled');
  assert.match(revealSrc, /res\.status === 404\) failed = 'This agent has no folder of its own on this computer/, 'a 404 from Open in Finder tells the person their open agent does not exist');
});

test('an unchanged refusal is not rewritten into the status region on the next tick; a changed one is', async () => {
  let because = 'this is a file, not a folder';
  const h = harness(() => ({ ok: false, because, files: [] }));
  await h.api.paintAgentFiles('ana');
  const msg = h.el['d-files-msg'];
  let writes = 0;
  const real = Object.getOwnPropertyDescriptor(msg, 'textContent');
  Object.defineProperty(msg, 'textContent', { get: real.get, set(v) { writes++; real.set.call(this, v); } });
  await h.api.paintAgentFiles('ana');
  assert.equal(writes, 0, 'the same refusal was written into the live region again');
  because = 'we could not read this folder';
  await h.api.paintAgentFiles('ana');
  assert.ok(writes > 0, 'a changed refusal was not shown');
  assert.match(msg.textContent, /We could not read this folder/);
});

test('a read that keeps failing on the network is not rewritten into the status region each tick', async () => {
  const h = harness(() => { throw new Error('offline'); });
  await h.api.paintAgentFiles('ana');
  const msg = h.el['d-files-msg'];
  assert.match(msg.textContent, /could not read this agent/);
  let writes = 0;
  const real = Object.getOwnPropertyDescriptor(msg, 'textContent');
  Object.defineProperty(msg, 'textContent', { get: real.get, set(v) { writes++; real.set.call(this, v); } });
  await h.api.paintAgentFiles('ana');
  assert.equal(writes, 0, 'the same network failure was written into the live region again');
});

test('opening an agent clears the previous agent\'s Files rows before its own arrive', () => {
  const at = SCRIPT.indexOf('function openDetail(sessionName, section, fromProject) {');
  const body = SCRIPT.slice(at, SCRIPT.indexOf('paintAgentFiles(a.sessionName);', at));
  assert.match(body, /fl\.textContent = ''/, 'the old rows stay on screen under the new agent');
  assert.match(body, /fm\.textContent = ''/);
  assert.match(body, /fa\.hidden = true/, 'the previous agent\'s View All stays');
  assert.match(body, /'d-filesall-list', 'd-filesall-msg'/, 'the previous agent\'s Files screen rows stay');
});

test('#3757 + #6724: the Files screen browses: folders, then files, by name only; a folder too big to list says so; Open in Finder sits there', async () => {
  const h = harness(() => ({ ok: true, dir: '', stamp: 'm', truncated: true, limit: 1000,
    dirs: [{ name: 'reports', modified: '2026-09-20T10:00:00Z' }],
    files: [{ name: 'f0.txt', size: 1 }, { name: 'f1.txt', size: 1 }] }));
  await h.api.paintAgentFilesAll('ana');
  assert.equal(h.calls[0], '/api/agent/ana/files/browse?dir=', 'the screen reads the browse route, at the top of Files');
  const rows = h.el['d-filesall-list'].children;
  assert.deepEqual(rows.map((r) => r.dataset.dir || r.dataset.doc), ['reports', 'f0.txt', 'f1.txt'], 'folders first, then files');
  assert.equal(rows[0].className, 'pj-doc pj-dir');
  assert.equal(h.el['d-filesall-more'].hidden, false);
  assert.match(h.el['d-filesall-more'].textContent, /more than 1,000 items/);
  assert.equal(h.el['d-filesall-path'].hidden, true, 'at the top there is no path line');
  // The Finder button lives on that screen, not in the sidebar.
  const side = PAGE.slice(PAGE.indexOf('id="d-files"'), PAGE.indexOf('</section>', PAGE.indexOf('id="d-files"')));
  assert.doesNotMatch(side, /d-files-finder/, 'Open in Finder is still in the sidebar');
  const screen = PAGE.slice(PAGE.indexOf('id="d-sec-files"'), PAGE.indexOf('</section>', PAGE.indexOf('id="d-sec-files"')));
  assert.match(screen, /id="d-files-finder"/, 'Open in Finder is not on the Files screen');
  assert.match(screen, /id="d-files-zip"/, '#6724: Download folder is not on the Files screen');
  assert.match(SCRIPT, /getElementById\('d-files-all'\)\.addEventListener\('click', \(\) => \{\s*if \(!CURRENT\) return;\s*detailGo\('files'\);/, 'View All does not open the Files screen');
});

test('#3757: a showing Files screen follows every change, an emptied folder included; a hidden one is not fetched', async () => {
  let files = [{ name: 'a.txt', size: 1 }];
  let stamp = 's1';
  const h = harness(() => ({ ok: true, total: files.length, stamp, files }));
  await h.api.paintAgentFiles('ana');
  assert.equal(h.calls.filter((u) => /files\/browse/.test(u)).length, 0, 'the Files screen was fetched while hidden');
  h.el['d-sec-files'].hidden = false;
  files = []; stamp = 's2';
  await h.api.paintAgentFiles('ana');
  await new Promise((r) => setImmediate(r));
  assert.equal(h.calls.filter((u) => /files\/browse/.test(u)).length, 1, 'an emptied folder left the showing Files screen stale');
  assert.equal(h.el['d-files'].hidden, true);
  assert.match(h.el['d-filesall-msg'].textContent, /no files yet/, 'the Files screen still lists what is gone');
});

test('#3757: a read that fails on the network keeps the section, with its reason (a failure is not "no files")', async () => {
  const h = harness(() => { throw new Error('offline'); });
  h.el['d-files'].hidden = true;
  await h.api.paintAgentFiles('ana');
  assert.equal(h.el['d-files'].hidden, false, 'a network failure hid the section as if there were no files');
  assert.match(h.el['d-files-msg'].textContent, /could not read this agent/);
});

test('#5865 + #6724: the Files screen points at no Finder button on any board (Linux hides it, Kosmos+ hides it, and the browser lists the folder itself)', async () => {
  const respond = () => ({ ok: true, dir: '', stamp: 'm', truncated: true, dirs: [], files: [{ name: 'f0.txt', size: 1 }] });
  for (const linux of [true, false]) {
    const h = harness(respond, card('ana'), linux);
    await h.api.paintAgentFilesAll('ana');
    assert.equal(h.el['d-filesall-more'].hidden, false, 'premise: the overflow line shows');
    assert.doesNotMatch(h.el['d-filesall-more'].textContent, /Finder|File Explorer/, (linux ? 'Linux' : 'Mac') + ': the line points at a Finder button');
  }
});
